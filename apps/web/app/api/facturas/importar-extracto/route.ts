import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { parsearExtracto, fechaISOLocal, clasificarMovimiento, type FormatoExtracto } from '@mantigestor/utils'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'
import { leerCuentasPropias } from '@/lib/cuentas-bancarias'

const FORMATOS_VALIDOS: FormatoExtracto[] = [
  'csv_santander', 'csv_bbva', 'csv_caixabank', 'csv_sabadell', 'csv_bankia', 'csv_abanca', 'generico'
]

/** Clave de identidad de un movimiento: día + importe (céntimos) + concepto */
function claveMovimiento(fecha: string, importe: number, concepto: string): string {
  return `${fecha.slice(0, 10)}|${importe}|${concepto.trim().toUpperCase()}`
}

/**
 * Marca como `duplicado` los movimientos que ya existen en la BD (#v):
 * mismo día, mismo importe y mismo concepto. Devuelve cuántos hay.
 * Si falla (sin sesión, sin BD), devuelve0 y no se marca nada.
 */
async function marcarDuplicados(
  req: NextRequest,
  movimientos: { fecha: string; importe: number; concepto: string; duplicado?: boolean }[]
): Promise<number> {
  try {
    if (movimientos.length === 0) return 0
    const { perfilId } = await resolvePerfilActivo(req)
    if (!perfilId) return 0

    const fechas = movimientos.map(m => m.fecha).sort()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { get: (n: string) => req.cookies.get(n)?.value, set: () => {}, remove: () => {} } }
    )
    const { data } = await supabase
      .from('movimientos_banco')
      .select('fecha, importe, concepto')
      .eq('perfilId', perfilId)
      .gte('fecha', fechas[0]!)
      .lte('fecha', fechas[fechas.length - 1]!)
      .limit(5000)
    if (!data) return 0

    const existentes = new Set(
      data.map(d => claveMovimiento(String(d.fecha), Number(d.importe), String(d.concepto)))
    )

    let duplicados = 0
    for (const m of movimientos) {
      if (existentes.has(claveMovimiento(m.fecha, m.importe, m.concepto))) {
        m.duplicado = true
        duplicados++
      }
    }
    return duplicados
  } catch {
    return 0
  }
}

/** Cuentas propias del perfil (si no hay sesión o falla, clasifica igual que antes) */
async function cuentasDelPerfil(req: NextRequest) {
  try {
    const { perfilId } = await resolvePerfilActivo(req)
    if (!perfilId) return []
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get: (name: string) => req.cookies.get(name)?.value,
          set: () => {},
          remove: () => {},
        },
      }
    )
    return await leerCuentasPropias(supabase, perfilId)
  } catch {
    return []
  }
}

export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 10, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }

    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const body = await req.json()
    const { csv, formato } = body as { csv: string; formato: string }

    if (!csv || typeof csv !== 'string') {
      return badRequest('csv requerido (texto del extracto)')
    }

    if (!formato || !FORMATOS_VALIDOS.includes(formato as FormatoExtracto)) {
      return badRequest(`formato inválido. Opciones: ${FORMATOS_VALIDOS.join(', ')}`)
    }

    if (csv.length > 500_000) {
      return badRequest('El archivo es demasiado grande (máx 500KB)')
    }

    const movimientos = parsearExtracto(csv, formato as FormatoExtracto)

    if (movimientos.length === 0) {
      return badRequest(
        'No se han podido leer movimientos del archivo. Comprueba que el CSV lleve cabecera con fecha, concepto e importe, o prueba con otro formato de banco.'
      )
    }

    // Clasificar cada movimiento como ingreso o gasto (o transferencia
    // entre cuentas propias del usuario, que no suma en ningún lado)
    const cuentas = await cuentasDelPerfil(req)
    const clasificados = movimientos.map(m => ({
      fecha: fechaISOLocal(m.fecha),
      concepto: m.concepto.trim() || 'Movimiento sin concepto',
      importe: m.importe,
      tipo: clasificarMovimiento(m.importe, m.concepto, cuentas),
      saldo: m.saldo,
      referencia: m.referencia,
    }))

    // Duplicados (#v): lo que ya está en la BD no se vuelve a importar
    const duplicados = await marcarDuplicados(req, clasificados)

    return NextResponse.json({
      movimientos: clasificados,
      total: clasificados.length,
      ingresos: clasificados.filter(m => m.tipo === 'ingreso').length,
      gastos: clasificados.filter(m => m.tipo === 'gasto').length,
      transferencias: clasificados.filter(m => m.tipo === 'transferencia').length,
      duplicados,
      cuentasPropias: cuentas.length,
    })
  } catch (error) {
    return serverError(error)
  }
}
