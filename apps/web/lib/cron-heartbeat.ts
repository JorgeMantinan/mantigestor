// ============================================================
// LATIDO DE LOS CRONS (#s)
//
// `verificarCron` lo marca al validar cada invocación: así el panel de
// salud muestra la ÚLTIMA ejecución de cada cron y detecta los que llevan
// muertos (o que jamás han corrido — el incidente de los9 crons muertos
// de2026-10-07 se habría visto en un vistazo).
//
// Best-effort: si falla (tabla, service role…), no rompe el cron.
// En test no se toca la BD.
// ============================================================

/** Días que se conservan los latidos (limpieza ocasional) */
const DIAS_RETENCION = 40

/** Marca que este cron acaba de arrancar (fire-and-forget). */
export function marcarEjecucionCron(ruta: string): void {
  if (process.env.NODE_ENV === 'test') return
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return

  void (async () => {
    try {
      const { createAdminClient } = await import('@/lib/supabase/admin')
      const admin = createAdminClient()
      const { error } = await admin
        .from('cron_heartbeats')
        .insert({ id: crypto.randomUUID(), ruta })
      if (error) return

      // Limpieza ocasional (1 de cada20 ejecuciones) para no acumular filas
      if (Math.random() < 0.05) {
        const corte = new Date(Date.now() - DIAS_RETENCION * 24 * 60 * 60 * 1000).toISOString()
        await admin.from('cron_heartbeats').delete().lt('creadoEn', corte)
      }
    } catch {
      // silencioso: el diagnóstico nunca puede tumbar un cron
    }
  })()
}
