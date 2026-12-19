import { NextResponse, type NextRequest } from 'next/server'
import { getAuthenticatedUser, unauthorized, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { pagaPrimeroPermitido } from '@/lib/ia'
import { resumenMetricasIA } from '@/lib/ia-metricas'

/**
 * GET /api/ia/estado
 * ¿Puede este usuario usar el botón "opencode #1" (IA de pago la primera)?
 * Devuelve solo un booleano: los correos autorizados viven en la env
 * `IA_PAGA_PRIMERO_CORREOS` y nunca salen del servidor.
 */
export async function GET(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 30, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }

    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    return NextResponse.json({
      pagaPrimeroDisponible: pagaPrimeroPermitido(user.email),
      // #19: latencia y fallos por slot de la cadena (solo para el propio usuario)
      metricas: resumenMetricasIA(),
    })
  } catch (error) {
    return serverError(error)
  }
}
