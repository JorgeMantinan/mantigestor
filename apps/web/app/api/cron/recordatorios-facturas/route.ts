import { NextResponse, type NextRequest } from 'next/server'
import { escapeHtml } from '@/lib/escape-html'
import { mapConcurrente } from '@/lib/concurrency'
import { verificarCron } from '@/lib/cron-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { notificarVencimientosProximos } from '@/lib/enviar-push'


export const maxDuration = 300
/**
 * Cron job: /api/cron/recordatorios-facturas
 *
 * Llamar una vez al día. Envía email de recordatorio por cada factura
 * emitida con fecha de vencimiento dentro de los próximos 7 días.
 * Crea también notificación in-app.
 */

interface _Perfil {
  id: string
  email: string | null
  nombre: string | null
}

interface FacturaVencimiento {
  id: string
  perfilId: string
  /** 'ingreso' (te deben) o 'gasto' (debes) */
  tipo: string
  numero: string
  emisorReceptor: string
  total: number
  fechaVencimiento: string
  diffDias: number
}

/**
 * Texto compartido entre la notificación in-app y el email.
 * Cubre las3 situaciones: vencida (diffDias<0), hoy y futuro.
 */
function etiquetaVencimiento(f: FacturaVencimiento): string {
  const importe = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(f.total / 100)
  const fecha = new Date(f.fechaVencimiento).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
  const cuando = f.diffDias < 0
    ? `VENCIDA hace${Math.abs(f.diffDias)} días`
    : f.diffDias === 0
      ? 'vence HOY'
      : f.diffDias === 1
        ? 'vence MAÑANA'
        : `vence en${f.diffDias} días`
  const concepto = f.tipo === 'gasto' ? 'Gasto' : 'Factura'
  return `${concepto} ${f.numero} — ${f.emisorReceptor} — ${importe} — ${cuando} (${fecha})`
}

export async function GET(req: NextRequest) {
    if (!verificarCron(req)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

  const supabase = createAdminClient()
  const hoy = new Date()

  const { data: facturas } = await supabase
    .from('facturas')
    .select('id, perfilId, tipo, numero, emisorReceptor, total, fechaVencimiento')
    // También los GASTOS (lo que debes pagar): antes solo se avisaba de cobros
    .in('tipo', ['ingreso', 'gasto'])
    .eq('estado', 'pendiente')
    .not('fechaVencimiento', 'is', null)

  if (!facturas || facturas.length === 0) {
    return NextResponse.json({ notified: 0, emails: 0 })
  }

  const pendientes = (facturas as Array<FacturaVencimiento & { fechaVencimiento: string }>)
    .map(f => ({
      ...f,
      diffDias: Math.ceil((new Date(f.fechaVencimiento).getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24)),
    }))
    // -30: también las VENCIDAS (hasta30 días de retraso), antes se ignoraban
    .filter(f => f.diffDias >= -30 && f.diffDias <= 7)
    .sort((a, b) => a.diffDias - b.diffDias)

  if (pendientes.length === 0) {
    return NextResponse.json({ notified: 0, emails: 0 })
  }

  // Agrupar por perfilId
  const porPerfil = new Map<string, FacturaVencimiento[]>()
  for (const f of pendientes) {
    const arr = porPerfil.get(f.perfilId) ?? []
    arr.push(f)
    porPerfil.set(f.perfilId, arr)
  }

  let notified = 0
  let emails = 0
  /** Facturas avisadas en esta ejecución → las que también reciben push */
  const notificadasAhora: FacturaVencimiento[] = []

  // Concurrencia acotada (antes:3 round-trips secuenciales por perfil)
  await mapConcurrente(Array.from(porPerfil), 5, async ([perfilId, facturasPerfil]) => {
    try {
      const { data: perfil } = await supabase
        .from('perfiles')
        .select('email, nombre')
        .eq('id', perfilId)
        .single()

      if (!perfil?.email) return

      // Dedup por FACTURA y ESTADO. La versión anterior guardaba solo el uuid
      // (el usuario veía un identificador en el dropdown): ahora el contenido
      // es texto legible y la clave de "ya avisada" es el número de factura
      // (+ si ya se avisó como vencida, para volver a avisar al entrar en mora).
      const { data: yaNotificadas } = await supabase
        .from('notificaciones')
        .select('contenido')
        .eq('perfilId', perfilId)
        .eq('tipo', 'factura_vencimiento')

      const contenidos = (yaNotificadas ?? []).map(n => String(n.contenido))
      const yaAvisada = (f: FacturaVencimiento) => contenidos.some(c => {
        if (c === f.id) return true // legacy: se guardaba solo el uuid
        if (!c.includes(`${f.numero} —`)) return false
        // ¿ya se avisó en el mismo estado (vencida o por vencer)?
        return f.diffDias < 0 ? c.includes('VENCIDA') : !c.includes('VENCIDA')
      })

      const nuevas = facturasPerfil.filter(f => !yaAvisada(f))
      for (const f of nuevas) notificadasAhora.push(f)

      if (nuevas.length === 0) return

      // Crear notificaciones in-app (texto legible, no uuid)
      const notifInserts = nuevas.map(f => ({
        id: crypto.randomUUID(),
        perfilId,
        tipo: 'factura_vencimiento',
        contenido: etiquetaVencimiento(f),
      }))
      await supabase.from('notificaciones').insert(notifInserts)
      notified += notifInserts.length

      // Enviar email
      await enviarEmailFacturas(
        perfil.email,
        perfil.nombre,
        nuevas,
        hoy
      )
      emails++
    } catch (e) {
      console.error('Error en recordatorio de facturas:', e)
    }
  })

  // Push: lo avisado ahora + lo que vence HOY o MAÑANA (para que el aviso
  // salte aunque la factura ya se hubiese notificado hace días). Antes se
  // spameaba a diario durante toda la ventana de7 días.
  const idsNuevas = new Set(notificadasAhora.map(f => f.id))
  const paraPush = [
    ...notificadasAhora,
    ...pendientes.filter(f => f.diffDias <= 1 && !idsNuevas.has(f.id)),
  ]
  const pushResult = await notificarVencimientosProximos(paraPush, supabase)

  return NextResponse.json({ notified, emails, pushEnviados: pushResult.pushEnviados, pushFallidos: pushResult.pushFallidos })
}

function formatearFactura(f: FacturaVencimiento): string {
  return `<li>${escapeHtml(etiquetaVencimiento(f))}</li>`
}

async function enviarEmailFacturas(
  email: string,
  nombre: string | null,
  facturas: FacturaVencimiento[],
  hoy: Date
) {
  if (!process.env.RESEND_API_KEY) return

  const { Resend } = await import('resend')
  const resend = new Resend(process.env.RESEND_API_KEY)

  const hoyTexto = hoy.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
  const lista = facturas.map(formatearFactura).join('')
  const totalPendiente = facturas.reduce((s, f) => s + f.total, 0)
  const totalFmt = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(totalPendiente / 100)

  const { error: sendError } = await resend.emails.send({
    from: process.env.EMAIL_FROM || 'MantiGestor <onboarding@resend.dev>',
    to: email,
    subject: `MantiGestor — Facturas con cobro próximo (${hoyTexto})`,
    html: `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #1a1a1a;">Tienes facturas próximas a vencer</h2>
        <p>Hola ${escapeHtml(nombre ?? '')},</p>
        <p>Estas facturas emitidas tienen fecha de cobro en los próximos días:</p>
        <div style="background: #fef3c7; padding: 16px; border-radius: 8px; margin: 16px 0;">
          <ul style="margin: 0; padding-left: 18px; line-height: 1.7;">${lista}</ul>
        </div>
        <p style="font-size: 16px;"><strong>Total pendiente: ${totalFmt}</strong></p>
        <a href="https://mantigestor.vercel.app/gestoria/facturas" style="display: inline-block; background: #eab308; color: #000; padding: 10px 20px; border-radius: 6px; text-decoration: none; font-weight: bold;">
          Ver facturas
        </a>
        <p style="color: #666; font-size: 12px; margin-top: 24px;">
          Este es un email automático de MantiGestor.
        </p>
      </div>
    `,
  })
  if (sendError) console.error('[cron:recordatorios-facturas] error de Resend:', sendError)
}
