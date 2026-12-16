import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo, esSoloLectura } from '@/lib/resolve-perfil-activo'
import { pedirIA, hayIADisponible, pagaPrimeroPermitido, pagaPrimeroSolicitado, type MensajeIA } from '@/lib/ia'
import { z } from 'zod'

export const maxDuration = 120

const ChatMessageSchema = z.object({
  mensaje: z.string().min(1, 'Mensaje requerido').max(4000, 'Mensaje demasiado largo'),
  historial: z.array(z.object({
    role: z.string(),
    content: z.string(),
  })).optional(),
  contexto: z.enum(['facturas', 'fiscal', 'nominas', 'alquiler', 'general']).optional(),
})

const SYSTEM_PROMPT = `Eres un asistente especializado en fiscalidad española para autónomos.
Ayudas a usuarios de MantiGestor, una aplicación de gestión financiera y fiscal.
Responde preguntas sobre:

- IVA (tipos, facturación, deducciones, Modelo 303)
- IRPF (retenciones, pagos fraccionados, Modelo 130)
- Facturación electrónica (SII, TicketBAI)
- Gastos deducibles para autónomos
- Calendario fiscal y plazos de presentación
- Gestión de alquiler (IRPF, deducciones)
- Nóminas y Seguridad Social para empleadas del hogar
- Cómo usar las funcionalidades de MantiGestor

Sé conciso, preciso y da ejemplos prácticos cuando sea posible.
Si no sabes algo, indícalo claramente.`

export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 10, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Intenta de nuevo en un minuto.' },
        { status: 429 }
      )
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const body = await req.json()
    const parsed = ChatMessageSchema.safeParse(body)
    if (!parsed.success) {
      return badRequest(parsed.error.flatten().fieldErrors)
    }

    const { mensaje, contexto } = parsed.data

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get: (name: string) => req.cookies.get(name)?.value,
          set: () => {},
          remove: () => {},
        },
      }
    )

    const { perfilId, rol } = await resolvePerfilActivo(req)
    // Escritura bloqueada para perfiles en modo solo lectura (visualizador)
    if (esSoloLectura(rol)) {
      return NextResponse.json({ error: 'El perfil está en modo solo lectura' }, { status: 403 })
    }

    if (!perfilId) {
      return NextResponse.json(
        { error: 'Perfil no encontrado' },
        { status: 404 }
      )
    }

    // Gate PRO: el asistente IA consume la API de un proveedor externo
    // (regla del producto: lo que usa IA va en PRO).
    if (!hayIADisponible()) {
      return Response.json({
        respuesta: 'La IA no está configurada en este despliegue (faltan las variables IA_*). Mientras tanto, puedes consultarme sobre conceptos generales de fiscalidad.',
      })
    }
    const { data: sub } = await supabase
      .from('suscripciones')
      .select('tier, estado')
      .eq('perfilId', perfilId)
      .in('estado', ['active', 'trialing'])
      .order('currentPeriodStart', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!sub || sub.tier !== 'PRO') {
      return NextResponse.json(
        { error: 'El asistente de IA requiere Plan Pro', requierePro: true },
        { status: 403 }
      )
    }

    await supabase.from('chat_historial').insert({
      id: crypto.randomUUID(),
      perfilId,
      rol: 'user',
      contenido: mensaje,
    })

    const { data: historialDB } = await supabase
      .from('chat_historial')
      .select('rol, contenido')
      .eq('perfilId', perfilId)
      // Solo roles válidos: nunca se envía un rol 'system' al modelo
      // (inyección de instrucciones de sistema desde filas insertables)
      .in('rol', ['user', 'assistant'])
      .order('creadoEn', { ascending: true })
      .limit(20)

    const contextoPrompt = contexto && contexto !== 'general'
      ? `\n\nEl usuario está navegando actualmente por la sección "${contexto.toUpperCase()}" del dashboard de MantiGestor. Contextualiza tus respuestas a esta sección:
- facturas: facturación, estados, pagos, crear/editar facturas, vencimientos
- fiscal: modelos fiscales (303, 130, 111, 100, RETA), plazos, deducciones
- nominas: nóminas, retenciones IRPF, Seguridad Social, empleados del hogar
- alquiler: alquiler de viviendas, gastos deducibles, declarar ingresos por alquiler`
      : ''

    const mensajes: MensajeIA[] = (historialDB ?? []).map(m => ({
      rol: m.rol === 'assistant' ? ('assistant' as const) : ('user' as const),
      contenido: m.contenido,
    }))
    // Garantiza que el mensaje actual cierra la conversación
    const ultimo = mensajes[mensajes.length - 1]
    if (!ultimo || ultimo.rol !== 'user' || ultimo.contenido !== mensaje) {
      mensajes.push({ rol: 'user', contenido: mensaje })
    }

    // Cadena de proveedores (IA_CADENA); si todos fallan, se responde con un
    // mensaje amable en vez de un500. "opencode #1" (cabecera + lista de correos
    // en env) pone la IA de pago la primera solo para las cuentas autorizadas.
    const pagaPrimero = pagaPrimeroSolicitado(req) && pagaPrimeroPermitido(user.email)
    const generada = await pedirIA({
      sistema: SYSTEM_PROMPT + contextoPrompt,
      mensajes,
      maxTokens: 2048,
      sesion: `mantigestor-chat-${perfilId}`,
    }, { pagaPrimero })

    const respuesta = generada?.texto
      || 'Lo siento, hubo un error al conectar con la IA. Por favor, inténtalo de nuevo más tarde.'

    await supabase.from('chat_historial').insert({
      id: crypto.randomUUID(),
      perfilId,
      rol: 'assistant',
      contenido: respuesta,
    })

    return Response.json({ respuesta, contexto })
  } catch (error) {
    return serverError(error)
  }
}
