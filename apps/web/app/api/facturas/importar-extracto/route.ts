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

    return NextResponse.json({
      movimientos: clasificados,
      total: clasificados.length,
      ingresos: clasificados.filter(m => m.tipo === 'ingreso').length,
      gastos: clasificados.filter(m => m.tipo === 'gasto').length,
      transferencias: clasificados.filter(m => m.tipo === 'transferencia').length,
      cuentasPropias: cuentas.length,
    })
  } catch (error) {
    return serverError(error)
  }
}
