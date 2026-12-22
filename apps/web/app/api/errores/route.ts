import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { z } from 'zod'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'

const ErrorSchema = z.object({
  ruta: z.string().min(1).max(200),
  mensaje: z.string().min(1).max(500),
  contexto: z.enum(['client', 'server']),
})

/**
 * POST /api/errores — captura de errores del cliente (#z1).
 * El `perfilId` SIEMPRE sale de la sesión (nunca del body): el navegador
 * solo manda ruta, mensaje y contexto.
 */
export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 10, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const body: unknown = await req.json()
    const parsed = ErrorSchema.safeParse(body)
    if (!parsed.success) return badRequest(parsed.error.flatten().fieldErrors)

    let perfilId: string | null = null
    try {
      const { perfilId: id } = await resolvePerfilActivo(req)
      perfilId = id ?? null
    } catch { /* sin perfil: se registra igual, sin vincular */ }

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { get: (n: string) => req.cookies.get(n)?.value, set: () => {}, remove: () => {} } }
    )

    const { error } = await supabase.from('app_errores').insert({
      id: crypto.randomUUID(),
      perfilId,
      ruta: parsed.data.ruta,
      mensaje: parsed.data.mensaje.replace(/\s+/g, ' ').slice(0, 500),
      contexto: parsed.data.contexto,
    })
    if (error) throw error

    return Response.json({ ok: true })
  } catch (error) {
    return serverError(error)
  }
}
