import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'
import { descripcionAccion } from '@/lib/ia-herramientas'
import { esDeshacible } from '@/lib/ia-deshacer'

/**
 * GET /api/ia/acciones — auditoría de lo que el asistente hizo (#x).
 * Últimas50 acciones del perfil activo, con una descripción legible
 * (la construye el servidor con `descripcionAccion` para no arrastrar
 * `lib/ia-herramientas` al navegador).
 */
export async function GET(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 20, windowMs: 60 * 1000 })
    if (!success) return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId } = await resolvePerfilActivo(req)
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const idioma = (req.nextUrl.searchParams.get('idioma') ?? 'es').slice(0, 10)
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { get: (n: string) => req.cookies.get(n)?.value, set: () => {}, remove: () => {} } }
    )

    const { data, error } = await supabase
      .from('ia_acciones')
      .select('id, herramienta, argumentos, resultado, deshacidaEn, creadoEn')
      .eq('perfilId', perfilId)
      .order('creadoEn', { ascending: false })
      .limit(50)
    if (error) throw error

    const acciones = (data ?? []).map(a => {
      let argumentos: Record<string, unknown> = {}
      try {
        const json: unknown = JSON.parse(String(a.argumentos))
        if (json && typeof json === 'object' && !Array.isArray(json)) argumentos = json as Record<string, unknown>
      } catch { /* argumentos ilegibles: se muestra la herramienta */ }

      return {
        id: String(a.id),
        herramienta: String(a.herramienta),
        descripcion: descripcionAccion(String(a.herramienta), argumentos, idioma),
        deshacida: a.deshacidaEn !== null,
        deshacible: esDeshacible(String(a.herramienta)),
        creadoEn: String(a.creadoEn),
      }
    })

    return Response.json({ data: acciones, total: acciones.length })
  } catch (error) {
    return serverError(error)
  }
}
