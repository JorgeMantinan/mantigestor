import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * ¿Tiene el perfil una suscripción PRO activa (o en periodo de prueba)?
 * Regla del producto: todo lo que usa IA (chat, clasificación de documentos,
 * OCR con IA) requiere Plan Pro.
 */
export async function tienePlanPro(supabase: SupabaseClient, perfilId: string): Promise<boolean> {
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
