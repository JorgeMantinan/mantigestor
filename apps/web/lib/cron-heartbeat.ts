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

import { after } from 'next/server'

/** Días que se conservan los latidos (limpieza ocasional) */
const DIAS_RETENCION = 40

/**
 * Marca que este cron acaba de arrancar (fire-and-forget).
 *
 * El volcado va con `after()` de Next: sin él, un cron que RESUELVE RÁPIDO
 * (p. ej. `push-notifications` que no tiene vencimientos y contesta en milisegundos)
 * apagaba la función antes de que el insert asíncrono terminara → **latido perdido**
 * y el panel de salud lo pintaba como "cron muerto". Con `after()` Next espera
 * a que termine antes de apagar la instancia. Si `after` no estuviera disponible
 * (contexto fuera de request), se cae al comportamiento anterior: mejor un latido
 * perdido que un cron roto.
 */
export function marcarEjecucionCron(ruta: string): void {
  if (process.env.NODE_ENV === 'test') return
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return

  const volcado = async () => {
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
  }

  try {
    after(volcado())
  } catch {
    // Sin contexto de request (tests, scripts): como antes, best-effort
    void volcado()
  }
}
