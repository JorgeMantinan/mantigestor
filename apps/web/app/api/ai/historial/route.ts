import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'

/**
 * GET /api/ai/historial
 * Últimas mensajes de la conversación del perfil activo, en orden cronológico
 * (para "Cargar historial" del chat /ai cuando se abre en otro navegador).
 * RLS: solo se leen filas del propio perfil (o de los gestionados).
 */
export async function GET(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 10, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId } = await resolvePerfilActivo(req)
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const limiteCrudo = Number(req.nextUrl.searchParams.get('limite') ?? '50')
    const limite = Number.isFinite(limiteCrudo) ? Math.min(100, Math.max(1, Math.trunc(limiteCrudo))) : 50

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { get: (n: string) => req.cookies.get(n)?.value, set: () => {}, remove: () => {} } }
    )

    // Se piden los más recientes y se devuelven en orden cronológico
    const { data, error } = await supabase
      .from('chat_historial')
      .select('rol, contenido, creadoEn')
      .eq('perfilId', perfilId)
      .in('rol', ['user', 'assistant'])
      .order('creadoEn', { ascending: false })
      .limit(limite)
    if (error) throw error

    const mensajes = [...(data ?? [])].reverse().map(m => ({
      role: m.rol === 'assistant' ? 'assistant' : 'user',
      content: m.contenido,
      creadoEn: String(m.creadoEn),
    }))

    return Response.json({ data: mensajes, total: mensajes.length })
  } catch (error) {
    return serverError(error)
  }
}
