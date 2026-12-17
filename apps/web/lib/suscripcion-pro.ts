import type { SupabaseClient } from '@supabase/supabase-js'

async function tierEsPro(supabase: SupabaseClient, perfilId: string): Promise<boolean> {
  if (!perfilId) return false
  const { data } = await supabase
    .from('suscripciones')
    .select('tier, estado')
    .eq('perfilId', perfilId)
    .in('estado', ['active', 'trialing'])
    .order('currentPeriodStart', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data?.tier === 'PRO'
}

/**
 * ¿Tiene Plan Pro este acceso?
 * Regla: **el plan del titular cubre también a las personas que gestiona**.
 * Si el perfil activo no tiene suscripción (p.ej. gestionando a otra persona),
 * se comprueba además el perfil PROPIO del usuario logueado (el que paga).
 */
export async function tienePlanPro(
  supabase: SupabaseClient,
  perfilId: string,
  userId?: string
): Promise<boolean> {
  if (await tierEsPro(supabase, perfilId)) return true
  if (!userId || perfilId === userId) return false

  const { data: propio } = await supabase
    .from('perfiles')
    .select('id')
    .eq('userId', userId)
    .maybeSingle()
  if (!propio?.id || propio.id === perfilId) return false

  return tierEsPro(supabase, propio.id)
}
