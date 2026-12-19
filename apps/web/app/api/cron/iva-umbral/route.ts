import { NextResponse, type NextRequest } from 'next/server'
import { verificarCron } from '@/lib/cron-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { escapeHtml } from '@/lib/escape-html'
import { esEmailEnviable, puedeEnviarResumen, type PreferenciaNotificacion } from '@/lib/email-enviable'
import { umbralIVA, netoIVATrimestre, contenidoAvisoIVA, hayQueAvisarIVA, yaAvisadoIVA, type FacturaIVA } from '@/lib/iva-umbral'
import { Resend } from 'resend'

/**
 * Cron job: /api/cron/iva-umbral
 *
 * Cada día a las07:45 UTC calcula el IVA NETO del trimestre en curso de cada
 * perfil (misma fórmula que el asistente) y, si supera `IVA_AVISO_EUR`
 * (por defecto500 €), deja una notificación in-app —una sola vez por
 * trimestre— y envía email si el usuario lo tiene activado.
 *
 * Para qué: el IVA recaudado no es tuyo, es de Hacienda; avisar a tiempo
 * permite apartarlo antes de que toque presentar el modelo.
 *
 * Seguridad: CRON_SECRET en cabecera (verificarCron).
 */

export const maxDuration = 300

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://mantigestor.vercel.app'

interface PerfilIVA {
  id: string
  email: string | null
  nombre: string | null
}

export async function GET(req: NextRequest) {
  try {
    if (!verificarCron(req)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const supabase = createAdminClient()
    const umbral = umbralIVA()
    const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null

    const { data: perfiles } = await supabase.from('perfiles').select('id, email, nombre')
    if (!perfiles || perfiles.length === 0) {
      return Response.json({ avisos: 0, emails: 0, umbral })
    }

    // Un trimestre de facturas basta: lo anterior no cuenta para el neto
    const inicioTrimestre = (() => {
      const ahora = new Date()
      const mes = Math.floor(ahora.getUTCMonth() / 3) * 3
      return new Date(Date.UTC(ahora.getUTCFullYear(), mes, 1)).toISOString()
    })()

    let avisos = 0
    let emails = 0
    let omitidos = 0

    for (const perfil of perfiles as PerfilIVA[]) {
      try {
        const { data: facturas, error } = await supabase
          .from('facturas')
          .select('tipo, baseImponible, iva, fechaEmision')
          .eq('perfilId', perfil.id)
          .gte('fechaEmision', inicioTrimestre)
          .limit(2000)
        if (error) throw error

        const resumen = netoIVATrimestre((facturas ?? []) as FacturaIVA[])
        if (!hayQueAvisarIVA(resumen, umbral)) continue
        if (await yaAvisadoIVA(supabase, perfil.id, resumen.etiqueta)) continue

        const contenido = contenidoAvisoIVA(resumen, umbral)
        const { error: errNotif } = await supabase.from('notificaciones').insert({
          id: crypto.randomUUID(),
          perfilId: perfil.id,
          tipo: 'iva_umbral',
          contenido,
        })
        if (errNotif) throw errNotif
        avisos++

        // Email opcional: mismo criterio que el resumen semanal
        const { data: prefs } = await supabase
          .from('preferencias_notificaciones')
          .select('canal, categoria, activo')
          .eq('perfilId', perfil.id)

        if (resend && perfil.email && esEmailEnviable(perfil.email)
          && puedeEnviarResumen((prefs ?? []) as PreferenciaNotificacion[])) {
          const { error: errMail } = await resend.emails.send({
            from: process.env.EMAIL_FROM || 'MantiGestor <onboarding@resend.dev>',
            to: perfil.email,
            subject: `Aviso de IVA: ${resumen.etiqueta} — ${resumen.neto} € por ingresar`,
            html: `
<div style="font-family:system-ui,-apple-system,sans-serif;color:#1a1a1a;max-width:560px;padding:24px">
  <h1 style="font-size:20px;margin:0 0 8px">Tu IVA del ${escapeHtml(resumen.etiqueta)}</h1>
  <p style="font-size:15px;margin:0 0 16px">
    Llevas <strong>${resumen.neto.toLocaleString('es-ES')} €</strong> por ingresar
    (recaudado ${resumen.ingresar.toLocaleString('es-ES')} € − soportado ${resumen.soportado.toLocaleString('es-ES')} €).
  </p>
  <p style="margin:0 0 16px;color:#6b7280">
    Ese dinero no es tuyo: es de Hacienda. Apartalo ahora para cuando toque presentar el modelo.
    Tu umbral de aviso es de ${umbral.toLocaleString('es-ES')} €.
  </p>
  <p style="margin:0">
    <a href="${APP_URL}/fiscal?seccion=modelo303" style="background:#1a1a1a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;display:inline-block">
      Ver el Modelo303
    </a>
  </p>
  <p style="color:#9ca3af;font-size:12px;margin-top:16px">Cifras orientativas, no sustituyen a un asesor fiscal.</p>
</div>`,
          })
          if (errMail) console.error('[cron:iva-umbral] error de Resend:', errMail)
          else emails++
        }
        omitidos++
      } catch (e) {
        console.error(`[cron:iva-umbral] error para perfil ${perfil.id}:`, e instanceof Error ? e.message : typeof e)
        omitidos++
      }
    }

    console.log(`[iva-umbral] avisos=${avisos} emails=${emails} umbral=${umbral}€ omitidos=${omitidos}`)
    return Response.json({ avisos, emails, umbral, omitidos })
  } catch (error) {
    console.error('[cron:iva-umbral] error:', error instanceof Error ? error.message : typeof error)
    return NextResponse.json({ error: 'Error calculando el IVA' }, { status: 500 })
  }
}
