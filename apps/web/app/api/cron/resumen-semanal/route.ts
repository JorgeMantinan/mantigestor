import { NextResponse, type NextRequest } from 'next/server'
import { verificarCron } from '@/lib/cron-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { esEmailEnviable, puedeEnviarResumen, type PreferenciaNotificacion } from '@/lib/email-enviable'
import { escapeHtml } from '@/lib/escape-html'
import { mapConcurrente } from '@/lib/concurrency'
import { getCalendarioFiscal, proximosPlazos } from '@mantigestor/utils'
import { Resend } from 'resend'

/**
 * Cron job: /api/cron/resumen-semanal
 *
 * Lunes06:30 UTC: resumen por usuario con lo que pasó en los últimos7 días
 * (facturas emitidas/recibidas), lo que tiene pendiente, sus próximos
 * vencimientos y los3 próximos plazos fiscales.
 *
 * · Respeta las preferencias de notificació n (ver puedeEnviarResumen).
 * · Omite emails de dominios de prueba (.test/.local…) que rebotarían.
 * · Si no hay nada que contar, no se envía (nadie quiere un email vacío).
 *
 * Seguridad: CRON_SECRET en cabecera (verificarCron).
 */

export const maxDuration = 300

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://mantigestor.vercel.app'

const euros = (centimos: number) =>
  (centimos / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

interface PerfilResumen {
  id: string
  email: string | null
  nombre: string | null
}

interface FacturaResumen {
  numero: string
  tipo: string
  emisorReceptor: string
  total: number
  fechaEmision: string
  fechaVencimiento: string | null
}

export async function GET(req: NextRequest) {
  try {
    if (!verificarCron(req)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null
    if (!resend) {
      return Response.json({ enviados: 0, motivo: 'sin RESEND_API_KEY' })
    }

    const supabase = createAdminClient()
    const { data: perfiles } = await supabase
      .from('perfiles')
      .select('id, email, nombre')

    if (!perfiles || perfiles.length === 0) {
      return Response.json({ enviados: 0, omitidos: 0 })
    }

    const desde = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const hoy = new Date().toISOString().slice(0, 10)
    const calendario = getCalendarioFiscal(new Date().getFullYear()).map(f => ({
      modeloNumero: f.modelo,
      periodo: f.descripcion,
      fechaLimiteReferencia: f.fechaLimite,
    }))
    const plazos = proximosPlazos(calendario, new Date(), 3)

    let enviados = 0
    let omitidos = 0

    await mapConcurrente(perfiles as PerfilResumen[], 3, async (perfil) => {
      try {
        const email = perfil.email
        if (!email || !esEmailEnviable(email)) {
          omitidos++
          return
        }

        const { data: preferencias } = await supabase
          .from('preferencias_notificaciones')
          .select('canal, categoria, activo')
          .eq('perfilId', perfil.id)
        if (!puedeEnviarResumen((preferencias ?? []) as PreferenciaNotificacion[])) {
          omitidos++
          return
        }

        const [nuevasRes, pendientesRes] = await Promise.all([
          supabase.from('facturas')
            .select('numero, tipo, emisorReceptor, total, fechaEmision, fechaVencimiento')
            .eq('perfilId', perfil.id)
            .gte('fechaEmision', desde)
            .limit(100),
          supabase.from('facturas')
            .select('numero, tipo, emisorReceptor, total, fechaEmision, fechaVencimiento')
            .eq('perfilId', perfil.id)
            .eq('estado', 'pendiente')
            .not('fechaVencimiento', 'is', null)
            .gte('fechaVencimiento', hoy)
            .order('fechaVencimiento', { ascending: true })
            .limit(5),
        ])

        const nuevas = (nuevasRes.data ?? []) as FacturaResumen[]
        const vencimientos = (pendientesRes.data ?? []) as FacturaResumen[]

        // Nada que contar → no se envía un email vacío
        if (nuevas.length === 0 && vencimientos.length === 0) {
          omitidos++
          return
        }

        const emitidas = nuevas.filter(f => f.tipo === 'ingreso')
        const recibidas = nuevas.filter(f => f.tipo === 'gasto')
        const suma = (lista: FacturaResumen[]) => lista.reduce((s, f) => s + f.total, 0)

        const filaFactura = (f: FacturaResumen) =>
          `<li><strong>${escapeHtml(f.numero)}</strong> · ${escapeHtml(f.emisorReceptor)} · ${euros(f.total)} €</li>`

        const html = `
<div style="font-family:system-ui,-apple-system,sans-serif;color:#1a1a1a;max-width:560px;padding:24px">
  <h1 style="font-size:22px;margin:0 0 4px">Resumen semanal</h1>
  <p style="color:#6b7280;margin:0 0 20px">Del ${desde} a hoy · ${escapeHtml(perfil.nombre ?? '')}</p>

  <h2 style="font-size:15px;margin:20px 0 6px">Últimos7 días</h2>
  ${nuevas.length === 0 ? '<p style="color:#6b7280;margin:0">Sin facturas nuevas.</p>' : `
    <p style="margin:0">
      ${emitidas.length} emitidas por <strong>${euros(suma(emitidas))} €</strong> ·
      ${recibidas.length} recibidas por <strong>${euros(suma(recibidas))} €</strong>
    </p>
    <ul style="margin:8px 0 0;padding-left:18px;font-size:14px">${nuevas.slice(0, 10).map(filaFactura).join('')}</ul>`}

  <h2 style="font-size:15px;margin:20px 0 6px">Próximos vencimientos</h2>
  ${vencimientos.length === 0
    ? '<p style="color:#6b7280;margin:0">Ninguno pendiente con fecha.</p>'
    : `<ul style="margin:0;padding-left:18px;font-size:14px">${vencimientos.map(f =>
        `<li><strong>${escapeHtml(f.numero)}</strong> · ${escapeHtml(f.emisorReceptor)} · ${euros(f.total)} € · vence ${String(f.fechaVencimiento).slice(0, 10)}</li>`
      ).join('')}</ul>`}

  <h2 style="font-size:15px;margin:20px 0 6px">Próximos plazos fiscales</h2>
  <ul style="margin:0;padding-left:18px;font-size:14px">
    ${plazos.map(p => {
      const fecha = p.fechaLimiteReferencia instanceof Date
        ? p.fechaLimiteReferencia
        : new Date(p.fechaLimiteReferencia)
      return `<li>${escapeHtml(String(p.modeloNumero ?? ''))} — ${escapeHtml(String(p.periodo ?? ''))} (hasta ${fecha.toLocaleDateString('es-ES')})</li>`
    }).join('')}
  </ul>

  <p style="margin-top:24px">
    <a href="${APP_URL}/dashboard" style="background:#1a1a1a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;display:inline-block">
      Abrir MantiGestor
    </a>
  </p>
  <p style="color:#9ca3af;font-size:12px;margin-top:16px">Cifras orientativas, no sustituyen a un asesor fiscal.</p>
</div>`

        const { error } = await resend.emails.send({
          from: process.env.EMAIL_FROM || 'MantiGestor <onboarding@resend.dev>',
          to: email,
          subject: `Resumen semanal MantiGestor — ${desde}`,
          html,
        })
        if (error) {
          console.error('[cron:resumen-semanal] error de Resend:', error)
          omitidos++
          return
        }
        enviados++
      } catch (e) {
        console.error(`[cron:resumen-semanal] error para perfil ${perfil.id}:`, e)
        omitidos++
      }
    })

    console.log(`[resumen-semanal] enviados=${enviados} omitidos=${omitidos} desde=${desde}`)
    return Response.json({ enviados, omitidos, desde })
  } catch (error) {
    console.error('[cron:resumen-semanal] error:', error instanceof Error ? error.message : typeof error)
    return NextResponse.json({ error: 'Error generando el resumen' }, { status: 500 })
  }
}
