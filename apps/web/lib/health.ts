// ============================================================
// SALUD DE LA APP (#s)
//
// Resumen de una mirada para el admin:
// · si cada cron se ha ejecutado y cuándo (latidos de verificarCron),
//   incluidos los que NUNCA han corrido (el incidente de los9 crons
//   muertos se habría visto de un vistazo);
// · frescura de la cadena de IA y de la actividad;
// · volumen de la plataforma.
//
// Todo con service_role (solo lo consume el panel admin).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Crons esperados (debe coincidir con apps/web/vercel.json — lo comprueba
 * __tests__/health.test.ts). Si añades un cron, añádelo aquí.
 */
export const CRONS_ESPERADOS: string[] = [
  '/api/cron/alertas-inteligentes',
  '/api/cron/auto-backup',
  '/api/cron/backup-semanal',
  '/api/cron/generar-facturas-recurrentes',
  '/api/cron/generar-modelos-trimestrales',
  '/api/cron/ia-aprendizaje',
  '/api/cron/iva-umbral',
  '/api/cron/purgar-chat',
  '/api/cron/push-notifications',
  '/api/cron/recordatorios-cobro',
  '/api/cron/recordatorios-facturas',
  '/api/cron/recordatorios-plazos',
  '/api/cron/resumen-diario',
  '/api/cron/resumen-semanal',
]

export interface SaludCron {
  ruta: string
  /** ISO de la última ejecución registrada (null = nunca) */
  ultima: string | null
  horasDesde: number | null
}

export interface SaludApp {
  crons: SaludCron[]
  /** Crons de la lista que no tienen ningún latido */
  cronsSinEjecutar: string[]
  /** Última llamada a la cadena de IA (ia_metricas) */
  ultimaLlamadaIA: string | null
  minutosDesdeIA: number | null
  /** Última notificación creada (actividad del producto) */
  ultimaActividad: string | null
  volumen: { perfiles: number; facturas: number; mensajesChat: number; push: number }
}

const horasDesde = (iso: string): number => {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 0
  return Math.max(0, Math.round((Date.now() - t) / 3_600_000))
}

export async function saludApp(admin: SupabaseClient): Promise<SaludApp> {
  const porDefecto: SaludApp = {
    crons: CRONS_ESPERADOS.map(ruta => ({ ruta, ultima: null, horasDesde: null })),
    cronsSinEjecutar: [...CRONS_ESPERADOS],
    ultimaLlamadaIA: null,
    minutosDesdeIA: null,
    ultimaActividad: null,
    volumen: { perfiles: 0, facturas: 0, mensajesChat: 0, push: 0 },
  }

  try {
    //1. Latidos de crons (últimos300 → el más reciente de cada ruta)
    const { data: latidos } = await admin
      .from('cron_heartbeats')
      .select('ruta, creadoEn')
      .order('creadoEn', { ascending: false })
      .limit(300)

    const ultimoPorRuta = new Map<string, string>()
    for (const l of latidos ?? []) {
      const ruta = String(l.ruta)
      if (!ultimoPorRuta.has(ruta)) ultimoPorRuta.set(ruta, String(l.creadoEn))
    }

    const crons: SaludCron[] = CRONS_ESPERADOS.map(ruta => {
      const ultima = ultimoPorRuta.get(ruta) ?? null
      return { ruta, ultima, horasDesde: ultima ? horasDesde(ultima) : null }
    })

    //2. Frescura de la IA y de la actividad
    const [ultimaIaRes, ultimaNotifRes, perfilesRes, facturasRes, chatRes, pushRes] = await Promise.all([
      admin.from('ia_metricas').select('creadoEn').order('creadoEn', { ascending: false }).limit(1).maybeSingle(),
      admin.from('notificaciones').select('creadoEn').order('creadoEn', { ascending: false }).limit(1).maybeSingle(),
      admin.from('perfiles').select('id', { count: 'exact', head: true }),
      admin.from('facturas').select('id', { count: 'exact', head: true }),
      admin.from('chat_historial').select('id', { count: 'exact', head: true }),
      admin.from('push_subscriptions').select('id', { count: 'exact', head: true }),
    ])

    const ultimaLlamadaIA = ultimaIaRes.data ? String(ultimaIaRes.data.creadoEn) : null
    const ultimaActividad = ultimaNotifRes.data ? String(ultimaNotifRes.data.creadoEn) : null

    return {
      crons,
      cronsSinEjecutar: crons.filter(c => !c.ultima).map(c => c.ruta),
      ultimaLlamadaIA,
      minutosDesdeIA: ultimaLlamadaIA
        ? Math.max(0, Math.round((Date.now() - Date.parse(ultimaLlamadaIA)) / 60_000))
        : null,
      ultimaActividad,
      volumen: {
        perfiles: perfilesRes.count ?? 0,
        facturas: facturasRes.count ?? 0,
        mensajesChat: chatRes.count ?? 0,
        push: pushRes.count ?? 0,
      },
    }
  } catch (e) {
    console.error('[salud] error:', e instanceof Error ? e.message : typeof e)
    return porDefecto
  }
}
