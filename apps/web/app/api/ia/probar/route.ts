import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAuthenticatedUser, unauthorized, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { esAdmin } from '@/lib/admin'
import { pedirIA } from '@/lib/ia'

/**
 * POST /api/ia/probar — test de latencia de la cadena (#r)
 *
 * Dispara1-5 llamadas reales (baratas: maxTokens10) contra la cadena y
 * devuelve tiempos por intento + resumen (media/mín/máx). Sirve para medir
 * de verdad la latencia de cada slot y decidir si cambiar `IA_CADENA`.
 *
 * SOLO administrador (ADMIN_CORREOS): hace llamadas de pago potenciales.
 * Rate limit:2/min.
 */

const ProbarSchema = z.object({
  pruebas: z.number().int().min(1).max(5).optional(),
})

interface ResultadoPrueba {
  ok: boolean
  ms: number
  proveedor: string | null
  error?: string
}

export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 2, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones (máx2/min)' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()
    if (!esAdmin(user.email)) {
      return NextResponse.json({ error: 'Solo administradores' }, { status: 403 })
    }

    const body: unknown = await req.json().catch(() => ({}))
    const parsed = ProbarSchema.safeParse(body ?? {})
    if (!parsed.success) return NextResponse.json({ error: 'pruebas entre1 y5' }, { status: 400 })
    const pruebas = parsed.data.pruebas ?? 3

    const resultados: ResultadoPrueba[] = []
    for (let i = 0; i < pruebas; i++) {
      const inicio = Date.now()
      const r = await pedirIA({
        sistema: 'Responde SOLO con la palabra: ok',
        mensajes: [{ rol: 'user', contenido: 'ping' }],
        maxTokens: 10,
        modeloChat: true,
      })
      const ms = Date.now() - inicio
      if (r) {
        resultados.push({ ok: true, ms, proveedor: r.proveedor })
      } else {
        resultados.push({ ok: false, ms, proveedor: null, error: 'sin respuesta de ningún slot' })
      }
    }

    const buenos = resultados.filter(x => x.ok).map(x => x.ms).sort((a, b) => a - b)
    const resumen = {
      pruebas,
      exitosas: buenos.length,
      fallos: resultados.length - buenos.length,
      msMin: buenos[0] ?? 0,
      msMax: buenos[buenos.length - 1] ?? 0,
      msMedio: buenos.length > 0 ? Math.round(buenos.reduce((s, v) => s + v, 0) / buenos.length) : 0,
    }

    console.log(`[ia-probar] ${resumen.exitosas}/${pruebas} ok · media ${resumen.msMedio}ms (mín ${resumen.msMin} · máx ${resumen.msMax})`)
    return Response.json({ resultados, resumen })
  } catch (error) {
    return serverError(error)
  }
}
