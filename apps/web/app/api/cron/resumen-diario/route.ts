import { NextResponse, type NextRequest } from 'next/server'
import { verificarCron } from '@/lib/cron-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { esEmailEnviable } from '@/lib/email-enviable'
import { escapeHtml } from '@/lib/escape-html'
import { getCalendarioFiscal, proximosPlazos } from '@mantigestor/utils'
import { Resend } from 'resend'

/**
 * Cron job: /api/cron/resumen-diario
 *
 * Cada mañana a las07:15 UTC envía un resumen del DÍA a los correos de la
 * env `RESUMEN_DIARIO_CORREOS` (lista blanca; vacío = desactivado):
 * facturas de hoy, vencimientos de hoy y plazos fiscales de hoy.
 *
 * · No envía nada si no hay novedades (nadie quiere un email vacío).
 * · `esEmailEnviable` descarta dominios de prueba.
 *
 * Seguridad: CRON_SECRET en cabecera (verificarCron).
 */

export const maxDuration = 120

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://mantigestor.vercel.app'
const euros = (centimos: number) =>
  (centimos / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function destinatarios(): string[] {
  return (process.env.RESUMEN_DIARIO_CORREOS ?? '')
    .split(',')
    .map(x => x.trim())
    .filter(Boolean)
}

export async function GET(req: NextRequest) {
  try {
    if (!verificarCron(req)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const lista = destinatarios().filter(esEmailEnviable)
    if (lista.length === 0) {
      return Response.json({ enviados: 0, motivo: 'RESUMEN_DIARIO_CORREOS vacío o solo dominios de prueba' })
    }

    const supabase = createAdminClient()
    const hoy = new Date().toISOString().slice(0, 10)
    const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null
    if (!resend) return Response.json({ enviados: 0, motivo: 'sin RESEND_API_KEY' })

    const calendario = getCalendarioFiscal(new Date().getFullYear()).map(f => ({
      modeloNumero: f.modelo,
      periodo: f.descripcion,
      fechaLimiteReferencia: f.fechaLimite,
    }))
    // Plazos con hasta2 días (los de hoy y los de mañana)
    const plazos = proximosPlazos(calendario, new Date(), 5)
      .filter(p => p.diasRestantes <= 1)

    let enviados = 0
    let sinNovedades = 0

    for (const email of lista) {
      try {
        const { data: perfil } = await supabase
          .from('perfiles')
          .select('id, nombre')
          .eq('email', email)
          .limit(1)
          .maybeSingle()
        if (!perfil?.id) {
          sinNovedades++
          continue
        }

        const [hoyRes, vencenHoyRes] = await Promise.all([
          supabase.from('facturas')
            .select('numero, tipo, emisorReceptor, total')
            .eq('perfilId', perfil.id)
            .eq('fechaEmision', hoy)
            .limit(50),
          supabase.from('facturas')
            .select('numero, tipo, emisorReceptor, total, fechaVencimiento')
            .eq('perfilId', perfil.id)
            .eq('estado', 'pendiente')
            .eq('fechaVencimiento', hoy)
            .limit(50),
        ])

        const nuevas = hoyRes.data ?? []
        const vencenHoy = vencenHoyRes.data ?? []
        // Nada que contar → no se envía un email vacío
        if (nuevas.length === 0 && vencenHoy.length === 0 && plazos.length === 0) {
          sinNovedades++
          continue
        }

        const fila = (f: { numero: string; tipo: string; emisorReceptor: string; total: number }) =>
          `<li><strong>${escapeHtml(f.numero)}</strong> — ${escapeHtml(f.emisorReceptor)} · ${euros(f.total)} €${f.tipo === 'gasto' ? ' (gasto)' : ''}</li>`

        const html = `
<div style="font-family:system-ui,-apple-system,sans-serif;color:#1a1a1a;max-width:560px;padding:24px">
  <h1 style="font-size:20px;margin:0 0 4px">Tu día en MantiGestor</h1>
  <p style="color:#6b7280;margin:0 0 16px">${new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
  ${nuevas.length > 0 ? `<h2 style="font-size:15px;margin:16px 0 4px">Facturas de hoy (${nuevas.length})</h2><ul style="margin:0;padding-left:18px;font-size:14px">${nuevas.map(fila).join('')}</ul>` : ''}
  ${vencenHoy.length > 0 ? `<h2 style="font-size:15px;margin:16px 0 4px">Vencen hoy (${vencenHoy.length})</h2><ul style="margin:0;padding-left:18px;font-size:14px">${vencenHoy.map(fila).join('')}</ul>` : ''}
  ${plazos.length > 0 ? `<h2 style="font-size:15px;margin:16px 0 4px">Plazos fiscales</h2><ul style="margin:0;padding-left:18px;font-size:14px">${plazos.map(p => {
      const fecha = p.fechaLimiteReferencia instanceof Date ? p.fechaLimiteReferencia : new Date(p.fechaLimiteReferencia)
      return `<li>${escapeHtml(String(p.modeloNumero))} — ${escapeHtml(String(p.periodo))} (${fecha.toLocaleDateString('es-ES')})</li>`
    }).join('')}</ul>` : ''}
  <p style="margin-top:20px"><a href="${APP_URL}/dashboard" style="background:#1a1a1a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;display:inline-block">Abrir MantiGestor</a></p>
</div>`

        const { error } = await resend.emails.send({
          from: process.env.EMAIL_FROM || 'MantiGestor <onboarding@resend.dev>',
          to: email,
          subject: `MantiGestor — resumen del día`,
          html,
        })
        if (error) {
          console.error('[cron:resumen-diario] error de Resend:', error)
          continue
        }
        enviados++
      } catch (e) {
        console.error(`[cron:resumen-diario] error para ${email}:`, e instanceof Error ? e.message : typeof e)
      }
    }

    console.log(`[resumen-diario] enviados=${enviados} sinNovedades=${sinNovedades} destinos=${lista.length}`)
    return Response.json({ enviados, sinNovedades, destinos: lista.length })
  } catch (error) {
    console.error('[cron:resumen-diario] error:', error instanceof Error ? error.message : typeof error)
    return NextResponse.json({ error: 'Error generando el resumen diario' }, { status: 500 })
  }
}
