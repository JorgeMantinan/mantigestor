import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { pagaPrimeroPermitido } from '@/lib/ia'
import { resumenMetricasIA } from '@/lib/ia-metricas'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'
import { usoMensualIA, inicioDelMes, limiteMensualIA } from '@/lib/ia-presupuesto'

/**
 * GET /api/ia/estado
 * Estado de la IA para el usuario actual:
 * · puede usar "opencode #1"? (la lista de correos vive en env, solo sale un booleano)
 * · métricas por slot (latencia/fallos, #19)
 * · consumo del mes vs. presupuesto (#20)
 * · valoraciones 👍/👎 recibidas (#18)
 */
export async function GET(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 30, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }

    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    let uso: ReturnType<typeof usoMensualIA> | null = null
    let feedback: { util: number; noUtil: number } | null = null

    try {
      const { perfilId } = await resolvePerfilActivo(req)
      if (perfilId) {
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

        if (limiteMensualIA() > 0) {
          const { count } = await supabase
            .from('chat_historial')
            .select('id', { count: 'exact', head: true })
            .eq('perfilId', perfilId)
            .eq('rol', 'user')
            .gte('creadoEn', inicioDelMes())
          uso = usoMensualIA(count ?? 0)
        }

        const [util, noUtil] = await Promise.all([
          supabase.from('chat_historial')
            .select('id', { count: 'exact', head: true })
            .eq('perfilId', perfilId).eq('rol', 'assistant').eq('feedback', 'util'),
          supabase.from('chat_historial')
            .select('id', { count: 'exact', head: true })
            .eq('perfilId', perfilId).eq('rol', 'assistant').eq('feedback', 'no_util'),
        ])
        feedback = { util: util.count ?? 0, noUtil: noUtil.count ?? 0 }
      }
    } catch {
      // Sin perfil resuelto se devuelve el resto igual (degradación graceful)
    }

    return NextResponse.json({
      pagaPrimeroDisponible: pagaPrimeroPermitido(user.email),
      // #19: latencia y fallos por slot de la cadena (solo para el propio usuario)
      metricas: resumenMetricasIA(),
      // #20: consumo del mes (null si no hay límite configurado)
      uso,
      // #18: valoraciones de sus respuestas
      feedback,
    })
  } catch (error) {
    return serverError(error)
  }
}
