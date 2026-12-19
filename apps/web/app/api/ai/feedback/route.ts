import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { z } from 'zod'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'

const FeedbackSchema = z.object({
  /** id de la fila asistente en chat_historial */
  mensajeId: z.string().min(1).max(60),
  valor: z.enum(['util', 'no_util']),
  /** La pregunta que provocó la respuesta (solo para el registro, no se guarda) */
  pregunta: z.string().max(400).optional(),
})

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
 * POST /api/ai/feedback — 👍/👎 de una respuesta del asistente (#18).
 * Solo se puede valorar una respuesta DEL PROPIO perfil (nunca se confía
 * en el id sin filtrar por perfilId). El 👎 queda además registrado en los
 * logs como "pregunta fallida" para poder afinar el prompt.
 */
export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 20, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const body: unknown = await req.json()
    const parsed = FeedbackSchema.safeParse(body)
    if (!parsed.success) return badRequest(parsed.error.flatten().fieldErrors)

    const { perfilId } = await resolvePerfilActivo(req)
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const supabase = supabaseDeReq(req)
    const { data, error } = await supabase
      .from('chat_historial')
      .update({ feedback: parsed.data.valor })
      .eq('id', parsed.data.mensajeId)
      .eq('perfilId', perfilId)
      .eq('rol', 'assistant')
      .select('id')

    if (error) throw error
    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Respuesta no encontrada' }, { status: 404 })
    }

    // Registro estructurado: con los 👎 se ven las preguntas que fallan
    console.log(
      `[ia-feedback] valor=${parsed.data.valor} perfil=${perfilId} mensaje=${parsed.data.mensajeId}` +
      (parsed.data.pregunta ? ` pregunta="${parsed.data.pregunta.replace(/[\r\n]+/g, ' ').slice(0, 200)}"` : '')
    )

    return Response.json({ ok: true, valor: parsed.data.valor })
  } catch (error) {
    return serverError(error)
  }
}
