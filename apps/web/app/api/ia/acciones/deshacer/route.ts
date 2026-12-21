import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { z } from 'zod'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo, esSoloLectura } from '@/lib/resolve-perfil-activo'
import { deshacerAccion } from '@/lib/ia-deshacer'

const DeshacerSchema = z.object({
  accionId: z.string().min(1).max(60),
})

/**
 * POST /api/ia/acciones/deshacer — revierte una acción que ejecutó el
 * asistente tras la confirmación (#x). La fila NO se borra: se marca
 * `deshacidaEn` para conservar la auditoría.
 */
export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 10, windowMs: 60 * 1000 })
    if (!success) return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const body: unknown = await req.json()
    const parsed = DeshacerSchema.safeParse(body)
    if (!parsed.success) return badRequest(parsed.error.flatten().fieldErrors)

    const { perfilId, rol } = await resolvePerfilActivo(req)
    if (esSoloLectura(rol)) {
      return NextResponse.json({ error: 'El perfil está en modo solo lectura' }, { status: 403 })
    }
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { get: (n: string) => req.cookies.get(n)?.value, set: () => {}, remove: () => {} } }
    )

    const { data: fila, error } = await supabase
      .from('ia_acciones')
      .select('id, herramienta, argumentos, resultado, deshacidaEn')
      .eq('id', parsed.data.accionId)
      .eq('perfilId', perfilId)
      .maybeSingle()
    if (error) throw error
    if (!fila) return NextResponse.json({ error: 'Acción no encontrada' }, { status: 404 })
    if (fila.deshacidaEn) return badRequest('Esa acción ya estaba deshecha')

    let argumentos: Record<string, unknown> = {}
    let resultado: Record<string, unknown> = {}
    try {
      const j1: unknown = JSON.parse(String(fila.argumentos))
      const j2: unknown = JSON.parse(String(fila.resultado))
      if (j1 && typeof j1 === 'object' && !Array.isArray(j1)) argumentos = j1 as Record<string, unknown>
      if (j2 && typeof j2 === 'object' && !Array.isArray(j2)) resultado = j2 as Record<string, unknown>
    } catch { /* se validará abajo */ }

    const r = await deshacerAccion(supabase, perfilId, {
      id: String(fila.id),
      herramienta: String(fila.herramienta),
      argumentos,
      resultado,
    })
    if (!r.ok) return badRequest(r.mensaje)

    const { error: errMarca } = await supabase
      .from('ia_acciones')
      .update({ deshacidaEn: new Date().toISOString() })
      .eq('id', fila.id)
      .eq('perfilId', perfilId)
    if (errMarca) console.error('IA accion marcar deshecha:', errMarca.message)

    console.log(`[ia-deshacer] ${fila.herramienta} por perfil ${perfilId}: ${r.mensaje}`)
    return Response.json({ ok: true, mensaje: r.mensaje })
  } catch (error) {
    return serverError(error)
  }
}
