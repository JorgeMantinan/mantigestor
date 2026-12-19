import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, serverError, badRequest } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo, esSoloLectura } from '@/lib/resolve-perfil-activo'
import { leerCuentasPropias } from '@/lib/cuentas-bancarias'
import { esTransferenciaPropia } from '@mantigestor/utils'

function supabaseDeReq(req: NextRequest) {
  return createServerClient(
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
}

/**
 * Reclasifica los movimientos YA GUARDADOS con las cuentas propias del
 * perfil: los que son transferencias entre esas cuentas pasan a
 * 'transferencia' (no cuentan como ingreso/gasto) y los que ya no encajan
 * vuelven a ingreso/gasto según su importe. Idempotente.
 */
export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 5, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId, rol } = await resolvePerfilActivo(req)
    if (esSoloLectura(rol)) {
      return NextResponse.json({ error: 'El perfil está en modo solo lectura' }, { status: 403 })
    }
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const supabase = supabaseDeReq(req)
    const cuentas = await leerCuentasPropias(supabase, perfilId)
    if (cuentas.length === 0) {
      return badRequest('Primero guarda al menos una cuenta bancaria propia')
    }

    const { data: movimientos, error } = await supabase
      .from('movimientos_banco')
      .select('id, concepto, importe, categoria')
      .eq('perfilId', perfilId)
      .limit(5000)
    if (error) throw error

    const aTransferencia: string[] = []
    const aNormal: string[] = []

    for (const m of movimientos ?? []) {
      const esPropia = esTransferenciaPropia(m.concepto, cuentas)
      const actual = m.categoria ?? (m.importe >= 0 ? 'ingreso' : 'gasto')
      if (esPropia && actual !== 'transferencia') aTransferencia.push(m.id)
      if (!esPropia && actual === 'transferencia') aNormal.push(m.id)
    }

    // Los ids van en `IN (...)`: se actualiza por trozos para no pasarse
    // del límite de longitud de la URL de PostgREST
    const enTrozos = (ids: string[], tamano = 200): string[][] => {
      const trozos: string[][] = []
      for (let i = 0; i < ids.length; i += tamano) trozos.push(ids.slice(i, i + tamano))
      return trozos
    }

    const idsNormales = new Set(aNormal)
    const deGasto = (movimientos ?? [])
      .filter(m => idsNormales.has(m.id) && m.importe < 0)
      .map(m => m.id)
    const deIngreso = (movimientos ?? [])
      .filter(m => idsNormales.has(m.id) && m.importe >= 0)
      .map(m => m.id)

    for (const trozo of enTrozos(aTransferencia)) {
      const { error: e1 } = await supabase
        .from('movimientos_banco')
        .update({ categoria: 'transferencia' })
        .in('id', trozo)
        .eq('perfilId', perfilId)
      if (e1) throw e1
    }
    // Vuelven a ingreso/gasto según el signo del importe
    for (const [ids, categoria] of [[deGasto, 'gasto'], [deIngreso, 'ingreso']] as const) {
      for (const trozo of enTrozos(ids)) {
        const { error: e2 } = await supabase
          .from('movimientos_banco')
          .update({ categoria })
          .in('id', trozo)
          .eq('perfilId', perfilId)
        if (e2) throw e2
      }
    }

    return Response.json({
      reclasificadas: aTransferencia.length,
      revertidas: aNormal.length,
      cuentas: cuentas.length,
    })
  } catch (error) {
    return serverError(error)
  }
}
