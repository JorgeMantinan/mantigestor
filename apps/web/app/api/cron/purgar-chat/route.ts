import { NextResponse, type NextRequest } from 'next/server'
import { verificarCron } from '@/lib/cron-auth'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Cron job: /api/cron/purgar-chat
 *
 * Retención de datos del asistente (#22, RGPD): borra las conversaciones
 * anteriores a `CHAT_HISTORIAL_DIAS` (por defecto90 días) y, si el resumen
 * de memoria de un perfil es más antiguo que ese corte, lo vacía también.
 *
 * Seguridad: CRON_SECRET en cabecera (verificarCron) + service role.
 */

export const maxDuration = 300

/** Días de retención del historial de chat (0 o ausente =90) */
function diasRetencion(): number {
  const valor = Number(process.env.CHAT_HISTORIAL_DIAS)
  return Number.isFinite(valor) && valor > 0 ? Math.trunc(valor) : 90
}

export async function GET(req: NextRequest) {
  try {
    if (!verificarCron(req)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const dias = diasRetencion()
    const corte = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString()
    const supabase = createAdminClient()

    //1. Conversaciones antiguas
    const { data: borradas, error } = await supabase
      .from('chat_historial')
      .delete()
      .lt('creadoEn', corte)
      .select('id')
    if (error) throw error

    //2. Memoria (resumen) más antigua que el corte → se vacía también
    const { data: memorias, error: errMemoria } = await supabase
      .from('perfiles')
      .update({ chatResumen: null, chatResumenHasta: null })
      .not('chatResumenHasta', 'is', null)
      .lt('chatResumenHasta', corte)
      .select('id')
    if (errMemoria) throw errMemoria

    const eliminadas = borradas?.length ?? 0
    const memoriasVaciadas = memorias?.length ?? 0
    // Línea estructurada: grep '[chat-purga]' en Vercel Logs
    console.log(`[chat-purga] dias=${dias} corte=${corte} mensajes=${eliminadas} memorias=${memoriasVaciadas}`)

    return Response.json({ ok: true, dias, corte, mensajes: eliminadas, memorias: memoriasVaciadas })
  } catch (error) {
    console.error('[chat-purga] error:', error instanceof Error ? error.message : typeof error)
    return NextResponse.json({ error: 'Error purgando el historial' }, { status: 500 })
  }
}
