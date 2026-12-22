import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { pagaPrimeroPermitido, cadenaIA } from '@/lib/ia'
import { resumenMetricasIA, historicoMetricas } from '@/lib/ia-metricas'
import { saludApp, type SaludApp } from '@/lib/health'
import { ultimosErrores } from '@/lib/errores'
import { calcularCostes, type CosteSlotIA } from '@/lib/ia-costes'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'
import { usoMensualIA, inicioDelMes, limiteMensualIA } from '@/lib/ia-presupuesto'
import { esAdmin, ultimasValoraciones } from '@/lib/admin'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * GET /api/ia/estado
 * Estado de la IA para el usuario actual:
 * · puede usar "opencode #1"? (la lista de correos vive en env, solo sale un booleano)
 * · consumo del mes vs. presupuesto (#20) y valoraciones 👍/👎 propias (#18)
 *
 * SOLO ADMIN (`ADMIN_CORREOS`) recibe además:
 * · métricas por slot (latencia/fallos, #19) y la cadena configurada
 * · las últimas valoraciones de todos los perfiles (qué preguntas fallan)
 */
export async function GET(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 30, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }

    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const admin = esAdmin(user.email)

    // Uso y valoraciones solo se calculan para el administrador: a los
    // usuarios normales no les interesa su consumo de IA ni las métricas
    // de la plataforma (el corte por presupuesto lo comunica el propio chat).
    let uso: ReturnType<typeof usoMensualIA> | null = null
    let feedback: { util: number; noUtil: number } | null = null

    if (admin) {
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
    }

    // ── Solo administrador ────────────────────────────────────────────────
    // Rango del histórico: ?dias=7|30|90 (validado a1..90)
    const diasCrudo = Number(req.nextUrl.searchParams.get('dias') ?? '7')
    const dias = Number.isFinite(diasCrudo) ? Math.min(90, Math.max(1, Math.trunc(diasCrudo))) : 7

    let metricas: ReturnType<typeof resumenMetricasIA> | undefined
    let metricasHistorico: Awaited<ReturnType<typeof historicoMetricas>> | undefined
    let salud: SaludApp | undefined
    let errores: Awaited<ReturnType<typeof ultimosErrores>> | undefined
    let costes: CosteSlotIA[] | undefined
    let cadena: { slot: string; modelo: string; modeloChat?: string; formato: string; timeoutMs: number }[] | undefined
    let valoraciones: Awaited<ReturnType<typeof ultimasValoraciones>> | undefined

    if (admin) {
      metricas = resumenMetricasIA()
      // Nunca salen claves ni URLs: solo slot, modelo y tiempos
      cadena = cadenaIA().map(p => ({
        slot: p.slot,
        modelo: p.modelo,
        ...(p.modeloChat ? { modeloChat: p.modeloChat } : {}),
        formato: p.formato,
        timeoutMs: p.timeoutMs ?? 0,
      }))
      try {
        const clienteAdmin = createAdminClient()
        valoraciones = await ultimasValoraciones(clienteAdmin)
        // Histórico persistido (ia_metricas): sobrevive a despliegues
        metricasHistorico = await historicoMetricas(clienteAdmin, dias)
        // Salud de la app (#s): latidos de los crons + frescura + volumen
        salud = await saludApp(clienteAdmin)
        // Errores recientes (#z1): los capturan las fronteras y serverError
        errores = await ultimosErrores(clienteAdmin, 20)
      } catch {
        valoraciones = [] // sin SERVICE_ROLE_KEY no hay histórico
        metricasHistorico = { porSlot: [], porDia: [], total: 0 }
      }
      // Coste € del rango por proveedor (#z4): precio por env,0 si no hay
      costes = calcularCostes(metricasHistorico?.porSlot ?? [], dias)
    }

    return NextResponse.json({
      pagaPrimeroDisponible: pagaPrimeroPermitido(user.email),
      admin,
      // De aquí en adelante, SOLO admin (uso, valoraciones, métricas, cadena
      // y valoraciones de todos los perfiles): a un usuario normal no le
      // interesan sus cifras de consumo ni las métricas de la plataforma.
      ...(admin ? { uso, feedback, metricas, dias, metricasHistorico, salud, errores, costes, cadena, valoraciones } : {}),
    })
  } catch (error) {
    return serverError(error)
  }
}
