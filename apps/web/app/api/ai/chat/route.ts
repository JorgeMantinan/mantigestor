import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo, esSoloLectura } from '@/lib/resolve-perfil-activo'
import { pedirIA, pedirIACorriendo, hayIADisponible, pagaPrimeroPermitido, pagaPrimeroSolicitado, validarImagenChat, type MensajeIA, type LlamadaHerramienta, type ResultadoStreaming } from '@/lib/ia'
import { HERRAMIENTAS, esEscritura, validarArgumentos, ejecutarHerramienta, descripcionAccion } from '@/lib/ia-herramientas'
import { tienePlanPro } from '@/lib/suscripcion-pro'
import { promptSistemaIA, seccionDeRuta, extraerSugerencias } from '@/lib/guia-app'
import { resumenNormativa } from '@/lib/fiscal/guia-fiscal'
import {
  VENTANA_CHAT, MAX_RESUMEN_MENSAJES, LIMITE_RESUMEN,
  mensajesSinResumir, promptResumen, bloqueMemoria, type FilaChat,
} from '@/lib/chat-memoria'
import { alcanzaLimiteIA, mensajeLimiteIA, usoMensualIA, inicioDelMes, limiteMensualIA } from '@/lib/ia-presupuesto'
import { flushMetricasIA } from '@/lib/ia-metricas'
import { detectarOportunidades, redactarOportunidades } from '@/lib/ia-oportunidades'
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
  /**
   * El usuario ha confirmado una acción pendiente ("Ejecutar" en la UI):
   * el servidor la ejecuta y responde. Solo llega desde nuestros chats.
   */
  confirmarAccion: z.object({
    herramienta: z.string().min(1).max(60),
    argumentos: z.record(z.string(), z.unknown()).optional(),
  }).optional(),
})

/** Argumentos crudos de una llamada a herramienta → objeto (JSON tolerante) */
function argsDeLlamada(llamada: LlamadaHerramienta): Record<string, unknown> {
  try {
    const json: unknown = JSON.parse(llamada.argumentos || '{}')
    if (json && typeof json === 'object' && !Array.isArray(json)) return json as Record<string, unknown>
  } catch { /* JSON roto → objeto vacío (lo dirá la validación) */ }
  return {}
}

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

/**
 * Memoria larga del asistente (#14).
 * · Lee el resumen guardado (`perfiles.chatResumen`) para inyectarlo.
 * · Si hay mensajes antiguos SIN resumir, lanza la condensación EN PARALELO
 *   (sin esperarla): el resultado se guarda para las PRÓXIMAS preguntas, así
 *   esta respuesta no se retrasa. Se espera al final de la petición.
 * Cualquier fallo deja la memoria vacía y el chat sigue funcionando.
 */
async function prepararMemoria(
  supabase: SupabaseClient,
  perfilId: string,
  pagaPrimero: boolean
): Promise<{ memoria: string; pendiente: Promise<void> }> {
  let resumen: string | null = null
  let hasta: string | null = null
  try {
    const { data } = await supabase
      .from('perfiles')
      .select('chatResumen, chatResumenHasta')
      .eq('id', perfilId)
      .maybeSingle()
    resumen = typeof data?.chatResumen === 'string' ? data.chatResumen : null
    hasta = data?.chatResumenHasta ? String(data.chatResumenHasta) : null
  } catch { /* sin memoria previa: se responde igual */ }

  const memoria = bloqueMemoria(resumen)

  const pendiente = (async () => {
    try {
      // Lo más antiguo que todavía NO está en el resumen (asc + `gt`), para
      // que la memoria cubra la conversación entera por orden, y como máximo
      // MAX_RESUMEN_MENSAJES de una vez (la siguiente petición sigue).
      let consulta = supabase
        .from('chat_historial')
        .select('rol, contenido, creadoEn')
        .eq('perfilId', perfilId)
        .in('rol', ['user', 'assistant'])
        .order('creadoEn', { ascending: true })
        .limit(MAX_RESUMEN_MENSAJES)
      if (hasta) consulta = consulta.gt('creadoEn', hasta)
      const { data: antiguas } = await consulta

      const filas: FilaChat[] = (antiguas ?? []).map(f => ({
        rol: String(f.rol),
        contenido: String(f.contenido),
        creadoEn: String(f.creadoEn),
      }))
      const pendientes = mensajesSinResumir(hasta, filas)
      if (pendientes.length === 0) return

      // Barato a propósito: sin herramientas y sin modelo de chat dedicado
      const r = await pedirIA({
        sistema: 'Eres un asistente que resume conversaciones. Devuelve SOLO el resumen, sin preámbulo.',
        mensajes: [{ rol: 'user', contenido: promptResumen(resumen, pendientes) }],
        maxTokens: 400,
      }, { pagaPrimero })
      if (!r?.texto) return

      const nuevo = r.texto.trim().replace(/\s+/g, ' ').slice(0, LIMITE_RESUMEN)
      // El tope es el mensaje MÁS RECIENTE de los resumidos (orden asc)
      const ultimoCreado = pendientes.map(p => p.creadoEn).sort().pop() ?? null
      const { error } = await supabase
        .from('perfiles')
        .update({
          chatResumen: nuevo,
          ...(ultimoCreado ? { chatResumenHasta: ultimoCreado } : {}),
        })
        .eq('id', perfilId)
      if (error) console.error('IA memoria guardar:', error.message)
    } catch (e) {
      console.error('IA memoria:', e instanceof Error ? e.message : typeof e)
    }
  })()

  return { memoria, pendiente }
}

/**
 * Última conclusión del análisis semanal de valoraciones (#o), si es reciente
 * (≤60 días). Solo lectura: la tabla tiene policy de SELECT para sesión.
 * Cualquier fallo → cadena vacía (el prompt sigue funcionando igual).
 */
async function ultimoAprendizaje(supabase: SupabaseClient): Promise<string> {
  try {
    const { data, error } = await supabase
      .from('ia_aprendizajes')
      .select('contenido, creadoEn')
      .order('creadoEn', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error || !data?.contenido) return ''
    const dias = (Date.now() - Date.parse(String(data.creadoEn))) / 86_400_000
    if (!Number.isFinite(dias) || dias > 60) return ''
    return String(data.contenido).slice(0, 3000)
  } catch {
    return ''
  }
}

/**
 * Preferencias que el usuario le ha dado al asistente (#t): "usa siempre
 * euros", "no me avises de gastos"… Se guardan en `perfiles.chatPreferencias`
 * (JSON de strings) y se inyectan en el prompt para que las respete.
 */
async function preferenciasIA(supabase: SupabaseClient, perfilId: string): Promise<string> {
  try {
    const { data, error } = await supabase
      .from('perfiles')
      .select('chatPreferencias')
      .eq('id', perfilId)
      .maybeSingle()
    if (error || !data?.chatPreferencias) return ''
    const json: unknown = JSON.parse(String(data.chatPreferencias))
    if (!Array.isArray(json) || json.length === 0) return ''
    return json
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map(x => `- ${x.trim()}`)
      .join('\n')
  } catch {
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

    const { mensaje, contexto, ruta, idioma, stream, imagen, confirmarAccion } = parsed.data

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

    // #20 Presupuesto mensual de IA: se comprueba ANTES de gastar una llamada
    // (si no está configurado IA_LIMITE_MES, no se hace ni la consulta)
    if (limiteMensualIA() > 0) {
      const { count } = await supabase
        .from('chat_historial')
        .select('id', { count: 'exact', head: true })
        .eq('perfilId', perfilId)
        .eq('rol', 'user')
        .gte('creadoEn', inicioDelMes())
      const usados = count ?? 0
      if (alcanzaLimiteIA(usados)) {
        return NextResponse.json(
          { error: mensajeLimiteIA(usados), limiteAlcanzado: true, uso: usoMensualIA(usados) },
          { status: 429 }
        )
      }
    }

    await supabase.from('chat_historial').insert({
      id: crypto.randomUUID(),
      perfilId,
      rol: 'user',
      contenido: mensaje,
    })

    // Cadena de proveedores (IA_CADENA); si todos fallan, se responde con un
    // mensaje amable en vez de un500. "opencode #1" (cabecera + lista de correos
    // en env) pone la IA de pago la primera solo para las cuentas autorizadas.
    const pagaPrimero = pagaPrimeroSolicitado(req) && pagaPrimeroPermitido(user.email)

    // Ventana de contexto: los ÚLTIMOS mensajes (no los más antiguos) en orden
    // cronológico; lo anterior vive en el resumen de memoria (#14)
    const { data: historialDB } = await supabase
      .from('chat_historial')
      .select('rol, contenido')
      .eq('perfilId', perfilId)
      // Solo roles válidos: nunca se envía un rol 'system' al modelo
      // (inyección de instrucciones de sistema desde filas insertables)
      .in('rol', ['user', 'assistant'])
      .order('creadoEn', { ascending: false })
      .limit(VENTANA_CHAT)

    const mensajes: MensajeIA[] = [...(historialDB ?? [])].reverse().map(m => ({
      rol: m.rol === 'assistant' ? ('assistant' as const) : ('user' as const),
      contenido: m.contenido,
    }))
    // Garantiza que el mensaje actual cierra la conversación
    const ultimo = mensajes[mensajes.length - 1]
    if (!ultimo || ultimo.rol !== 'user' || ultimo.contenido !== mensaje) {
      mensajes.push({ rol: 'user', contenido: mensaje })
    }

    // Memoria de conversaciones antiguas (#14): la condensación corre en
    // paralelo y se espera al final de la petición (no retrasa la respuesta)
    const { memoria, pendiente: memoriaPendiente } = await prepararMemoria(supabase, perfilId, pagaPrimero)

    if (imagenIA) {
      // El modelo ve la foto; este aviso le recuerda que debe mirarla
      const u = mensajes[mensajes.length - 1]
      if (u) u.contenido = `${u.contenido}\n\n(El usuario ha adjuntado una foto a este mensaje: descríbela o responde a lo que se ve en ella)`
    }

    // Las herramientas (consulta de datos y acciones) solo en streaming:
    // la FAQ y otros llamadores siguen en JSON puro sin tocar la BD.
    const conHerramientas = Boolean(stream)

    // Resumen de cifras + situaciones abiertas para proponer (#k), en paralelo
    const [resumenDatos, oportunidades, aprendizaje, preferencias] = await Promise.all([
      resumenParaElAsistente(supabase, perfilId),
      conHerramientas
        ? detectarOportunidades(supabase, perfilId).then(redactarOportunidades)
        : Promise.resolve(''),
      conHerramientas ? ultimoAprendizaje(supabase) : Promise.resolve(''),
      preferenciasIA(supabase, perfilId),
    ])

    const peticion = {
      sistema: promptSistemaIA(contexto, {
        seccion: seccionDeRuta(ruta),
        resumen: resumenDatos,
        idioma,
        herramientas: conHerramientas,
        memoria,
        // #17: guía fiscal de la app (campos y conceptos verificados)
        normativa: resumenNormativa(),
        // #K: movimientos sin conciliar, facturas vencidas, cobros de la semana
        oportunidades,
        // #O: conclusiones del análisis semanal de sus 👍/👎
        aprendizaje,
        // #T: lo que el usuario le ha pedido que respete siempre
        preferencias,
      }),
      mensajes,
      maxTokens: 2048,
      sesion: `mantigestor-chat-${perfilId}`,
      // #15: el chat puede usar modelo propio (IA_<SLOT>_MODELO_CHAT)
      modeloChat: true,
      ...(imagenIA ? { imagen: imagenIA } : {}),
      ...(conHerramientas ? { herramientas: HERRAMIENTAS } : {}),
    }

    const mensajeError = 'Lo siento, hubo un error al conectar con la IA. Por favor, inténtalo de nuevo más tarde.'

    // Guarda la respuesta completa en el historial (best-effort) y devuelve
    // su id (la UI lo usa para el 👍/👎, #18). '' = no se pudo guardar.
    const guardarRespuesta = async (respuesta: string): Promise<string> => {
      const id = crypto.randomUUID()
      try {
        const { error } = await supabase.from('chat_historial').insert({
          id,
          perfilId,
          rol: 'assistant',
          contenido: respuesta,
        })
        if (error) return ''
        return id
      } catch (e) {
        console.error('IA chat historial:', e instanceof Error ? e.message : typeof e)
        return ''
      }
    }

    /**
     * Ronda FINAL (sin herramientas): el modelo ve los resultados de las
     * consultas y responde en directo. Sin tools → no puede pedir otra.
     */
    const rondaFinal = (lista: MensajeIA[], porToken: (t: string) => void) =>
      pedirIACorriendo({ ...peticion, mensajes: lista, herramientas: undefined }, porToken, { pagaPrimero })

    /** Ejecuta una acción YA confirmada y devuelve los mensajes para la respuesta */
    const ejecutarConfirmada = async (accion: NonNullable<typeof confirmarAccion>): Promise<MensajeIA[]> => {
      const nombre = accion.herramienta
      const validado = validarArgumentos(nombre, accion.argumentos ?? {})
      if (!validado.ok) throw new Error(validado.error)
      // Solo herramientas de escritura: una lectura no necesita confirmación
      if (!esEscritura(nombre)) throw new Error('Acción no permitida')
      const resultado = await ejecutarHerramienta(supabase, perfilId, nombre, validado.args)

      // Auditoría (#x): se registra para listarla y poder deshacerla
      try {
        const { error: errAccion } = await supabase.from('ia_acciones').insert({
          id: crypto.randomUUID(),
          perfilId,
          herramienta: nombre,
          argumentos: JSON.stringify(validado.args),
          resultado, // ya es un JSON string con los datos para deshacer
        })
        if (errAccion) console.error('IA accion registrar:', errAccion.message)
      } catch (e) {
        console.error('IA accion registrar:', e instanceof Error ? e.message : typeof e)
      }

      const llamada: LlamadaHerramienta = {
        id: `call_${crypto.randomUUID()}`,
        nombre,
        argumentos: JSON.stringify(validado.args),
      }
      return [
        ...peticion.mensajes,
        { rol: 'assistant', contenido: '', toolCalls: [llamada] },
        { rol: 'tool', contenido: resultado, toolCallId: llamada.id },
      ]
    }

    // ---------- Streaming (SSE): la respuesta llega token a token ----------
    if (stream) {
      const encoder = new TextEncoder()
      let respuesta = ''

      const flujo = new ReadableStream<Uint8Array>({
        async start(controller) {
          const enviar = (datos: unknown) =>
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(datos)}\n\n`))
          const porToken = (t: string) => {
            respuesta += t
            enviar({ token: t })
          }
          try {
            let generada: ResultadoStreaming | null = null
            let accion: { herramienta: string; argumentos: Record<string, unknown>; descripcion: string } | null = null
            /** CSV preparado por exportar_facturas (#n): va al botón de descarga */
            let descarga: { nombre: string; filas: string[][] } | null = null

            if (confirmarAccion) {
              // El usuario ha pulsado "Ejecutar": se ejecuta y se responde
              generada = await rondaFinal(await ejecutarConfirmada(confirmarAccion), porToken)
            } else {
              // Ronda A: con herramientas (el proveedor puede no soportarlas)
              const rondaA = await pedirIACorriendo(peticion, porToken, { pagaPrimero })
              generada = rondaA

              // ids estables aunque el proveedor no los envíe
              const llamadas = (rondaA?.toolCalls ?? []).map((l, i) => ({
                ...l,
                id: l.id || `call_${i}`,
              }))
              const mensajeAsistente: MensajeIA = { rol: 'assistant', contenido: respuesta, toolCalls: llamadas }
              const escrituras = llamadas.filter(l => esEscritura(l.nombre))
              const lecturas = llamadas.filter(l => !esEscritura(l.nombre))

              if (escrituras.length > 0) {
                // #13: NUNCA se ejecuta sola → se pide confirmación en la UI
                const primera = escrituras[0]!
                const validado = validarArgumentos(primera.nombre, argsDeLlamada(primera))
                if (validado.ok) {
                  accion = {
                    herramienta: primera.nombre,
                    argumentos: validado.args,
                    descripcion: descripcionAccion(primera.nombre, validado.args, idioma ?? 'es'),
                  }
                } else {
                  // Argumentos inválidos: se lo devolvemos al modelo para que explique
                  generada = await rondaFinal([
                    ...peticion.mensajes,
                    mensajeAsistente,
                    { rol: 'tool', contenido: JSON.stringify({ ok: false, error: validado.error }), toolCallId: primera.id },
                  ], porToken)
                }
              } else if (lecturas.length > 0) {
                // #16: se consultan sus datos REALES y se le responden con ellos
                const mensajesB: MensajeIA[] = [...peticion.mensajes, mensajeAsistente]
                for (const llamada of lecturas) {
                  const validado = validarArgumentos(llamada.nombre, argsDeLlamada(llamada))
                  let salida = validado.ok
                    ? await ejecutarHerramienta(supabase, perfilId, llamada.nombre, validado.args)
                    : JSON.stringify({ ok: false, error: validado.error })

                  // #n: si preparó un CSV, las filas NO se las pasamos al modelo
                  // (llevaría1000 líneas en el contexto) → van al botón de descarga
                  try {
                    const parse = JSON.parse(salida) as { filas?: string[][] }
                    if (Array.isArray(parse.filas) && parse.filas.length > 0) {
                      descarga = {
                        nombre: `facturas-${new Date().toISOString().slice(0, 10)}.csv`,
                        filas: parse.filas,
                      }
                      delete parse.filas
                      salida = JSON.stringify(parse)
                    }
                  } catch { /* no traía filas: se pasa tal cual */ }

                  mensajesB.push({ rol: 'tool', contenido: salida, toolCallId: llamada.id })
                }
                generada = await rondaFinal(mensajesB, porToken)
              }
            }

            if (accion) {
              // Pendiente de "Ejecutar": todavía no hay nada que guardar
              enviar({
                fin: true,
                respuesta,
                proveedor: generada?.proveedor ?? null,
                truncado: false,
                requiereConfirmacion: true,
                accion,
              })
            } else {
              if (!generada && !respuesta) respuesta = mensajeError
              // #12: se separa la línea SUGERENCIAS (pasa a ser chips en la UI)
              const { respuesta: limpia, sugerencias } = extraerSugerencias(respuesta)
              const mensajeId = await guardarRespuesta(limpia)
              enviar({
                fin: true,
                respuesta: limpia,
                proveedor: generada?.proveedor ?? null,
                truncado: generada?.truncado ?? false,
                parcial: generada?.parcial ?? false,
                sugerencias,
                // #18: id de la fila para poder valorar (👍/👎) la respuesta
                ...(mensajeId ? { mensajeId } : {}),
                // #n: CSV listo para descargar desde el chat
                ...(descarga ? { descarga } : {}),
              })
            }
          } catch (e) {
            // Nunca se queda el stream colgado: se cierra con lo que haya
            console.error('IA chat stream:', e instanceof Error ? e.message : typeof e)
            if (!respuesta) respuesta = mensajeError
            try { await guardarRespuesta(respuesta) } catch { /* best-effort */ }
            try {
              enviar({ fin: true, respuesta, proveedor: null, truncado: false, parcial: true })
            } catch { /* el cliente ya se habrá ido */ }
          } finally {
            // Se espera la condensación de memoria (#14) y el volcado de
            // métricas a la BD antes de cerrar (no retrasan el primer token)
            try { await memoriaPendiente } catch { /* ya capturado dentro */ }
            try { await flushMetricasIA() } catch { /* best-effort */ }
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
    // Si hay una acción confirmada, se ejecuta antes de responder
    let listaFinal = peticion.mensajes
    if (confirmarAccion) {
      try {
        listaFinal = await ejecutarConfirmada(confirmarAccion)
      } catch (e) {
        return badRequest({ confirmarAccion: [e instanceof Error ? e.message : 'Acción no válida'] })
      }
    }
    const generada = await pedirIA({ ...peticion, mensajes: listaFinal, herramientas: undefined }, { pagaPrimero })

    // #12: la línea SUGERENCIAS final se convierte en chips de seguimiento
    const { respuesta, sugerencias } = extraerSugerencias(generada?.texto || mensajeError)

    const mensajeId = await guardarRespuesta(respuesta)
    // Se espera la condensación de memoria (#14) y el volcado de métricas
    await memoriaPendiente
    await flushMetricasIA()

    return Response.json({
      respuesta,
      contexto,
      // Badge "quién ha respondido" y aviso si la respuesta se cortó por tokens
      proveedor: generada?.proveedor ?? null,
      truncado: generada?.truncado ?? false,
      sugerencias,
      // #18: id de la fila para poder valorar (👍/👎) la respuesta
      ...(mensajeId ? { mensajeId } : {}),
    })
  } catch (error) {
    return serverError(error)
  }
}

/**
 * DELETE /api/ai/chat — borra TODO el historial de chat del perfil activo
 * (#22, RGPD: derecho de supresión). También vacía la memoria de
 * conversaciones antiguas. La UI lo usa en "Limpiar historial".
 */
export async function DELETE(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 5, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId, rol } = await resolvePerfilActivo(req)
    if (esSoloLectura(rol)) {
      return NextResponse.json({ error: 'El perfil está en modo solo lectura' }, { status: 403 })
    }
    if (!perfilId) {
      return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })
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

    // RLS: solo se borran filas del propio perfil (o de sus gestionados)
    const { data, error } = await supabase
      .from('chat_historial')
      .delete()
      .eq('perfilId', perfilId)
      .select('id')
    if (error) throw error

    const { error: errMemoria } = await supabase
      .from('perfiles')
      .update({ chatResumen: null, chatResumenHasta: null })
      .eq('id', perfilId)
    if (errMemoria) console.error('IA historial memoria:', errMemoria.message)

    const mensajes = data?.length ?? 0
    console.log(`[ia-historial] borrado perfil=${perfilId} mensajes=${mensajes}`)
    return Response.json({ ok: true, mensajes })
  } catch (error) {
    return serverError(error)
  }
}
