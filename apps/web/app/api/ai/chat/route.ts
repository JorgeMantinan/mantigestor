import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo, esSoloLectura } from '@/lib/resolve-perfil-activo'
import { pedirIA, pedirIACorriendo, hayIADisponible, pagaPrimeroPermitido, pagaPrimeroSolicitado, validarImagenChat, type MensajeIA } from '@/lib/ia'
import { tienePlanPro } from '@/lib/suscripcion-pro'
import { promptSistemaIA, seccionDeRuta } from '@/lib/guia-app'
import { getCalendarioFiscal, proximosPlazos } from '@mantigestor/utils'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

export const maxDuration = 120

const ChatMessageSchema = z.object({
  mensaje: z.string().min(1, 'Mensaje requerido').max(4000, 'Mensaje demasiado largo'),
  historial: z.array(z.object({
    role: z.string(),
    content: z.string(),
  })).optional(),
  contexto: z.enum(['facturas', 'fiscal', 'nominas', 'alquiler', 'general']).optional(),
  /** Ruta donde navega el usuario (para situar la respuesta en su pantalla) */
  ruta: z.string().max(300).optional(),
  /** Idioma de la interfaz: es | en | ca | gl | eu */
  idioma: z.string().max(10).optional(),
  /** Respuesta en directo (SSE) en vez de un JSON completo */
  stream: z.boolean().optional(),
  /** Foto adjunta (data URL base64, máx. 5 MB) para "escanea esto" desde el chat */
  imagen: z.string().max(8_000_000).optional(),
})

/**
 * Cifras reales del perfil (facturas del año, vencimientos, IVA del trimestre,
 * nóminas y próximos plazos) para que el asistente aconseje con datos y no
 * inventados. Si algo falla, devuelve cadena vacía: el prompt sigue funcionando.
 */
async function resumenParaElAsistente(supabase: SupabaseClient, perfilId: string): Promise<string> {
  try {
    const ahora = new Date()
    const anio = ahora.getFullYear()
    const inicioTrimestre = `${anio}-${String(Math.floor(ahora.getMonth() / 3) * 3 + 1).padStart(2, '0')}-01`
    const hoy = ahora.toISOString().slice(0, 10)
    const euros = (centimos: number) => Math.round(centimos / 100).toLocaleString('es-ES')

    const [facturasRes, nominasRes, perfilRes] = await Promise.all([
      supabase.from('facturas')
        .select('tipo, total, estado, fechaEmision, fechaVencimiento, baseImponible, iva')
        .eq('perfilId', perfilId)
        .gte('fechaEmision', `${anio}-01-01`)
        .lt('fechaEmision', `${anio + 1}-01-01`)
        .limit(500),
      supabase.from('nominas').select('id').eq('perfilId', perfilId).eq('anyo', anio).limit(100),
      supabase.from('perfiles').select('perfilFiscal').eq('id', perfilId).maybeSingle(),
    ])

    type FacturaResumen = {
      tipo: string
      total: number
      estado: string
      fechaEmision: string
      fechaVencimiento: string | null
      baseImponible: number
      iva: number | null
    }
    const facturas = (facturasRes.data ?? []) as FacturaResumen[]
    const ingresos = facturas.filter(f => f.tipo === 'ingreso')
    const gastos = facturas.filter(f => f.tipo === 'gasto')
    const pendientes = facturas.filter(f => f.estado === 'pendiente')
    const lineas: string[] = []

    lineas.push(`- Perfil: ${perfilRes.data?.perfilFiscal ?? 'sin definir'} · facturas ${anio}: ${ingresos.length} ingresos por ${euros(ingresos.reduce((s, f) => s + f.total, 0))} € y ${gastos.length} gastos por ${euros(gastos.reduce((s, f) => s + f.total, 0))} €`)

    if (pendientes.length > 0) {
      lineas.push(`- Pendientes: ${pendientes.length} por ${euros(pendientes.reduce((s, f) => s + f.total, 0))} €`)
    }

    const proximos = facturas
      .filter(f => f.fechaVencimiento && f.fechaVencimiento >= hoy && f.estado !== 'pagada')
      .sort((a, b) => (a.fechaVencimiento ?? '').localeCompare(b.fechaVencimiento ?? ''))
      .slice(0, 3)
    if (proximos.length > 0) {
      const detalle = proximos.map(f => {
        const [, m, d] = (f.fechaVencimiento ?? '').split('-')
        return `${d}/${m} ${f.tipo === 'ingreso' ? 'cobro' : 'pago'} ${euros(f.total)} €`
      }).join(' · ')
      lineas.push(`- Próximos vencimientos: ${detalle}`)
    }

    const trimestre = facturas.filter(f => f.fechaEmision >= inicioTrimestre)
    const ivaIngresar = trimestre.filter(f => f.tipo === 'ingreso')
      .reduce((s, f) => s + Math.round(f.baseImponible * ((f.iva ?? 0) / 100)), 0)
    const ivaSoportado = trimestre.filter(f => f.tipo === 'gasto')
      .reduce((s, f) => s + Math.round(f.baseImponible * ((f.iva ?? 0) / 100)), 0)
    lineas.push(`- IVA del trimestre en curso: a ingresar ${euros(ivaIngresar)} €, soportado ${euros(ivaSoportado)} € → neto ${euros(ivaIngresar - ivaSoportado)} €`)

    const nNominas = (nominasRes.data ?? []).length
    if (nNominas > 0) lineas.push(`- Nóminas registradas en ${anio}: ${nNominas}`)

    const calendario = getCalendarioFiscal(anio).map(f => ({
      modeloNumero: f.modelo,
      periodo: f.descripcion,
      fechaLimiteReferencia: f.fechaLimite,
    }))
    const plazos = proximosPlazos(calendario, ahora, 3)
    if (plazos.length > 0) {
      const detalle = plazos.map(p => {
        const fecha = p.fechaLimiteReferencia instanceof Date ? p.fechaLimiteReferencia : new Date(p.fechaLimiteReferencia)
        return `${p.modeloNumero} ${p.periodo} (${fecha.toLocaleDateString('es-ES')})`
      }).join(' · ')
      lineas.push(`- Próximos plazos fiscales: ${detalle}`)
    }

    return lineas.join('\n')
  } catch (e) {
    // Sin resumen el asistente sigue funcionando con sus conocimientos generales
    console.error('IA resumen:', e instanceof Error ? e.message : typeof e)
    return ''
  }
}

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

    const { mensaje, contexto, ruta, idioma, stream, imagen } = parsed.data

    // Foto adjunta: se valida aquí (mime +5 MB) y se pasa al proveedor de IA
    const imagenIA = imagen ? validarImagenChat(imagen) : null
    if (imagen && !imagenIA) {
      return badRequest({ imagen: ['Imagen no válida (jpeg/png/webp/gif, máx. 5 MB)'] })
    }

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
    // El plan del titular cubre también a las personas que gestiona
    if (!(await tienePlanPro(supabase, perfilId, user.id))) {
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
    if (imagenIA) {
      // El modelo ve la foto; este aviso le recuerda que debe mirarla
      const u = mensajes[mensajes.length - 1]
      if (u) u.contenido = `${u.contenido}\n\n(El usuario ha adjuntado una foto a este mensaje: descríbela o responde a lo que se ve en ella)`
    }

    const peticion = {
      sistema: promptSistemaIA(contexto, {
        seccion: seccionDeRuta(ruta),
        resumen: await resumenParaElAsistente(supabase, perfilId),
        idioma,
      }),
      mensajes,
      maxTokens: 2048,
      sesion: `mantigestor-chat-${perfilId}`,
      ...(imagenIA ? { imagen: imagenIA } : {}),
    }

    const mensajeError = 'Lo siento, hubo un error al conectar con la IA. Por favor, inténtalo de nuevo más tarde.'

    // Guarda la respuesta completa en el historial (best-effort)
    const guardarRespuesta = async (respuesta: string) => {
      try {
        await supabase.from('chat_historial').insert({
          id: crypto.randomUUID(),
          perfilId,
          rol: 'assistant',
          contenido: respuesta,
        })
      } catch (e) {
        console.error('IA chat historial:', e instanceof Error ? e.message : typeof e)
      }
    }

    // ---------- Streaming (SSE): la respuesta llega token a token ----------
    if (stream) {
      const encoder = new TextEncoder()
      let respuesta = ''

      const flujo = new ReadableStream<Uint8Array>({
        async start(controller) {
          const enviar = (datos: unknown) =>
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(datos)}\n\n`))
          try {
            const generada = await pedirIACorriendo(peticion, token => {
              respuesta += token
              enviar({ token })
            }, { pagaPrimero })

            if (!generada) respuesta = mensajeError
            await guardarRespuesta(respuesta)
            enviar({
              fin: true,
              respuesta,
              proveedor: generada?.proveedor ?? null,
              truncado: generada?.truncado ?? false,
              parcial: generada?.parcial ?? false,
            })
          } catch (e) {
            // Nunca se queda el stream colgado: se cierra con lo que haya
            console.error('IA chat stream:', e instanceof Error ? e.message : typeof e)
            if (!respuesta) respuesta = mensajeError
            try { await guardarRespuesta(respuesta) } catch { /* best-effort */ }
            try {
              enviar({ fin: true, respuesta, proveedor: null, truncado: false, parcial: true })
            } catch { /* el cliente ya se habrá ido */ }
          } finally {
            try { controller.close() } catch { /* ya cerrado */ }
          }
        },
      })

      return new Response(flujo, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          // Nginx/Vercel no deben bufferizar el stream
          'X-Accel-Buffering': 'no',
        },
      })
    }

    // ---------- Respuesta completa (JSON): retrocompatible ----------
    const generada = await pedirIA(peticion, { pagaPrimero })

    const respuesta = generada?.texto || mensajeError

    await guardarRespuesta(respuesta)

    return Response.json({
      respuesta,
      contexto,
      // Badge "quién ha respondido" y aviso si la respuesta se cortó por tokens
      proveedor: generada?.proveedor ?? null,
      truncado: generada?.truncado ?? false,
    })
  } catch (error) {
    return serverError(error)
  }
}
