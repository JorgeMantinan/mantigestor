import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'

/**
 * GET /api/facturas/vencimientos
 * Próximas facturas pendientes de cobro/pago (para el aviso proactivo del
 * chat): las5 más cercanas con fecha de vencimiento >= hoy.
 * Solo lectura del propio perfil (o de los gestionados).
 */
export async function GET(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 20, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId } = await resolvePerfilActivo(req)
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const hoy = new Date().toISOString().slice(0, 10)
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { get: (n: string) => req.cookies.get(n)?.value, set: () => {}, remove: () => {} } }
    )

    const { data, error } = await supabase
      .from('facturas')
      .select('id, numero, tipo, emisorReceptor, total, fechaVencimiento')
      .eq('perfilId', perfilId)
      .eq('estado', 'pendiente')
      .not('fechaVencimiento', 'is', null)
      .gte('fechaVencimiento', hoy)
      .order('fechaVencimiento', { ascending: true })
      .limit(5)
    if (error) throw error

    const vencimientos = (data ?? []).map(f => ({
      id: f.id,
      numero: f.numero,
      tipo: f.tipo,
      emisorReceptor: f.emisorReceptor,
      total: f.total, // céntimos
      fechaVencimiento: String(f.fechaVencimiento).slice(0, 10),
    }))

    return Response.json({
      data: vencimientos,
      total: vencimientos.reduce((s, f) => s + f.total, 0),
    })
  } catch (error) {
    return serverError(error)
  }
}
