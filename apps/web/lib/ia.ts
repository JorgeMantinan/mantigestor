// ============================================================
// CLIENTE DE IA UNIFICADO CON CADENA DE PROVEEDORES
//
// Objetivo: poder funcionar gratis a diario, y encender un proveedor de pago
// (OpenCode Go, Anthropic…) en los meses que se pague, sin tocar código.
//
// La cadena es GENÉRICA: cada nombre de IA_CADENA es un slot con sus propias
// variables IA_<NOMBRE>_URL / _KEY / _MODELO / _FORMATO / _TIMEOUT_MS.
// Ejemplos reales:
//   paga        IA_PAGA_*        OpenCode Go / Anthropic / OpenAI…
//   cloudflare  IA_CLOUDFLARE_*  Workers AI (10k neuronas/día gratis)
//   gratis      IA_GRATIS_*      OpenRouter / Groq / cualquier compatible
//   local       IA_LOCAL_*       Ollama en tu PC (http://localhost:11434/v1)
//
// Orden: IA_CADENA (por defecto "cloudflare,gratis,local,paga": el pago va
// el último para no gastar cuota; el botón "opencode #1" lo adelanta).
// Un slot vacío se salta; si uno falla (401/429/sin red) o SUPERA SU TIMEOUT, se pasa al siguiente.
// El timeout por slot permite primos rápidos: p.ej. cloudflare con8 s → si
// Cloudflare está caído o bloqueado (los bloqueos por fútbol en España pegan
// a sus rangos de IP), se cae a OpenRouter enseguida en vez de colgarse45 s.
// ============================================================

export type FormatoIA = 'anthropic' | 'openai'
/** Nombre de slot: cualquier identificador (paga, cloudflare, gratis, local…) */
export type SlotIA = string

import type { HerramientaDef } from './ia-herramientas'
import { registrarMetricaIA } from './ia-metricas'
export type { HerramientaDef }

export interface ProveedorIA {
  slot: SlotIA
  /** URL raíz del proveedor (sin el sufijo del endpoint) */
  url: string
  clave: string
  modelo: string
  /** Modelo alternativo para el chat (IA_<SLOT>_MODELO_CHAT), si existe */
  modeloChat?: string
  formato: FormatoIA
  /** Timeout propio en ms (IA_<SLOT>_TIMEOUT_MS); si falta, el global */
  timeoutMs?: number
}

export interface MensajeIA {
  /** 'tool' solo en la ronda de respuesta a una llamada a herramienta */
  rol: 'user' | 'assistant' | 'tool'
  contenido: string
  /** Llamadas a herramientas emitidas por este mensaje (formato OpenAI) */
  toolCalls?: LlamadaHerramienta[]
  /** id de la herramienta a la que responde este mensaje (rol 'tool') */
  toolCallId?: string
}

/** Llamada a una herramienta pedida por el modelo (function calling) */
export interface LlamadaHerramienta {
  id: string
  nombre: string
  /** Argumentos en crudo (JSON como string); validar antes de usarlos */
  argumentos: string
}

export interface PeticionIA {
  sistema?: string
  mensajes: MensajeIA[]
  /** Imagen adjunta al último mensaje del usuario (base64 sin el prefijo data:) */
  imagen?: { mime: string; base64: string }
  maxTokens?: number
  /** ID de sesión estable (OpenCode lo pide para enrutar y cachear) */
  sesion?: string
  /** Usa IA_<SLOT>_MODELO_CHAT si está definido (solo el chat de asistente) */
  modeloChat?: boolean
  /**
   * Herramientas disponibles (function calling). Solo viajan a los proveedores
   * en formato OpenAI; el formato Anthropic las ignora y responde sin ellas.
   */
  herramientas?: HerramientaDef[]
}

const TIMEOUT_POR_DEFECTO_MS = 45_000
/** Por defecto el pago va el ÚLTIMO (no gastar cuota si lo gratis resuelve) */
const CADENA_POR_DEFECTO = 'cloudflare,gratis,local,paga'
/** Nombres de slot válidos: letras, números, guion y guion bajo */
const NOMBRE_SLOT = /^[a-z0-9][a-z0-9_-]*$/

function entornoSlot(slot: SlotIA): Record<string, string | undefined> {
  const s = slot.toUpperCase()
  return {
    url: process.env[`IA_${s}_URL`],
    clave: process.env[`IA_${s}_KEY`],
    modelo: process.env[`IA_${s}_MODELO`],
    // Modelo SOLO para el chat (opcional): IA_<SLOT>_MODELO_CHAT
    modeloChat: process.env[`IA_${s}_MODELO_CHAT`],
    formato: process.env[`IA_${s}_FORMATO`],
  }
}

/** Timeout de un slot: propio (IA_<SLOT>_TIMEOUT_MS) o el global (IA_TIMEOUT_MS). */
function timeoutSlot(slot: SlotIA): number {
  const propio = Number(process.env[`IA_${slot.toUpperCase()}_TIMEOUT_MS`])
  if (Number.isFinite(propio) && propio > 0) return propio
  const global = Number(process.env.IA_TIMEOUT_MS)
  return Number.isFinite(global) && global > 0 ? global : TIMEOUT_POR_DEFECTO_MS
}

/**
 * Proveedores configurados, en el orden de `IA_CADENA`.
 * - Anthropic sigue funcionando solo con `ANTHROPIC_API_KEY` (retrocompatibilidad).
 * - En local, `IA_LOCAL_KEY` es opcional (Ollama no valida la clave).
 * - `pagaPrimero` mueve el slot `paga` al principio (botón "opencode #1").
 */
export function cadenaIA(opciones?: { pagaPrimero?: boolean }): ProveedorIA[] {
  const orden = (process.env.IA_CADENA ?? CADENA_POR_DEFECTO)
    .split(',')
    .map(x => x.trim().toLowerCase())
    .filter(x => NOMBRE_SLOT.test(x))
    .filter((x, i, arr) => arr.indexOf(x) === i) // sin duplicados

  const proveedores: ProveedorIA[] = []

  for (const slot of orden) {
    const cfg = entornoSlot(slot)

    // Retrocompatibilidad: solo ANTHROPIC_API_KEY → slot "paga" en formato Anthropic
    if (slot === 'paga' && !cfg.url && !cfg.clave && process.env.ANTHROPIC_API_KEY) {
      proveedores.push({
        slot,
        url: 'https://api.anthropic.com/v1',
        clave: process.env.ANTHROPIC_API_KEY,
        modelo: cfg.modelo ?? 'claude-sonnet-4-20250514',
        ...(cfg.modeloChat ? { modeloChat: cfg.modeloChat } : {}),
        formato: 'anthropic',
        timeoutMs: timeoutSlot(slot),
      })
      continue
    }

    const clave = cfg.clave ?? (slot === 'local' ? 'ollama' : undefined)
    if (!cfg.url || !clave || !cfg.modelo) continue

    const formato: FormatoIA = cfg.formato?.toLowerCase() === 'anthropic' ? 'anthropic' : 'openai'
    proveedores.push({
      slot,
      url: cfg.url.replace(/\/+$/, ''),
      clave,
      modelo: cfg.modelo,
      ...(cfg.modeloChat ? { modeloChat: cfg.modeloChat } : {}),
      formato,
      timeoutMs: timeoutSlot(slot),
    })
  }

  // "opencode #1": si el usuario tiene permiso y lo pide, la IA de pago pasa
  // a ir la primera (por defecto va la última para no gastar cuota).
  if (opciones?.pagaPrimero) {
    const i = proveedores.findIndex(p => p.slot === 'paga')
    if (i > 0) {
      const [paga] = proveedores.splice(i, 1)
      if (paga) proveedores.unshift(paga)
    }
  }

  return proveedores
}

/**
 * Correos con permiso para usar "opencode #1" (IA de pago la primera).
 * La lista vive en `IA_PAGA_PRIMERO_CORREOS` (env), nunca en el código ni en
 * el cliente: desde el navegador solo viaja un booleano.
 */
export function pagaPrimeroPermitido(email: string | null | undefined): boolean {
  if (!email) return false
  const lista = (process.env.IA_PAGA_PRIMERO_CORREOS ?? '')
    .split(',')
    .map(x => x.trim().toLowerCase())
    .filter(Boolean)
  if (lista.length === 0) return false
  return lista.includes(email.trim().toLowerCase())
}

/** ¿Lo pide esta petición? (cabecera `x-ia-paga-primero:1` del botón). */
export function pagaPrimeroSolicitado(req: Request): boolean {
  return req.headers.get('x-ia-paga-primero') === '1'
}

/** ¿Hay algún proveedor de IA configurado? */
export function hayIADisponible(): boolean {
  return cadenaIA().length > 0
}

function endpoint(proveedor: ProveedorIA): string {
  return proveedor.formato === 'anthropic'
    ? `${proveedor.url}/messages`
    : `${proveedor.url}/chat/completions`
}

function cabeceras(proveedor: ProveedorIA, sesion?: string): Record<string, string> {
  const base: Record<string, string> = { 'Content-Type': 'application/json' }
  if (proveedor.formato === 'anthropic') {
    base['x-api-key'] = proveedor.clave
    base['anthropic-version'] = '2023-06-01'
  } else {
    base.Authorization = `Bearer ${proveedor.clave}`
  }
  // OpenCode pide un ID de sesión estable para enrutar y cachear el prompt
  if (proveedor.url.includes('opencode.ai')) {
    base['x-opencode-session'] = sesion ?? 'mantigestor'
  }
  return base
}

function cuerpo(proveedor: ProveedorIA, p: PeticionIA, stream = false, conUso = true): unknown {
  const maxTokens = p.maxTokens ?? 1500
  // #15: el chat puede usar un modelo propio (IA_<SLOT>_MODELO_CHAT)
  const modelo = p.modeloChat && proveedor.modeloChat ? proveedor.modeloChat : proveedor.modelo
  const ultimoUser = [...p.mensajes].reverse().find(m => m.rol === 'user')

  if (proveedor.formato === 'anthropic') {
    const content: unknown[] = []
    if (p.imagen && ultimoUser) {
      content.push({ type: 'image', source: { type: 'base64', media_type: p.imagen.mime, data: p.imagen.base64 } })
    }
    content.push({ type: 'text', text: ultimoUser?.contenido ?? '' })

    // Anthropic no soporta 'tool' en este flujo: solo se piden herramientas
    // en formato OpenAI (donde sí están todas las rutas actuales).
    const mensajes = p.mensajes
      .filter(m => m.rol !== 'tool')
      .map((m, i, arr) =>
        i === arr.length - 1 && m.rol === 'user'
          ? { role: 'user', content }
          : { role: m.rol, content: m.contenido }
      )

    return {
      model: modelo,
      max_tokens: maxTokens,
      ...(stream ? { stream: true } : {}),
      ...(p.sistema ? { system: p.sistema } : {}),
      messages: mensajes,
    }
  }

  // Compatible con OpenAI
  const mensajes = p.mensajes.map((m, i) => {
    // Respuesta a una llamada de herramienta
    if (m.rol === 'tool') {
      return { role: 'tool', tool_call_id: m.toolCallId ?? '', content: m.contenido }
    }
    // El asistente pidiendo herramientas (function calling)
    if (m.rol === 'assistant' && m.toolCalls?.length) {
      return {
        role: 'assistant',
        content: m.contenido || null,
        tool_calls: m.toolCalls.map(tc => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.nombre, arguments: tc.argumentos },
        })),
      }
    }
    if (i !== p.mensajes.length - 1 || m.rol !== 'user') {
      return { role: m.rol, content: m.contenido }
    }
    if (!p.imagen) return { role: m.rol, content: m.contenido }
    return {
      role: m.rol,
      content: [
        { type: 'image_url', image_url: { url: `data:${p.imagen.mime};base64,${p.imagen.base64}` } },
        { type: 'text', text: m.contenido },
      ],
    }
  })

  return {
    model: modelo,
    max_tokens: maxTokens,
    ...(stream ? { stream: true } : {}),
    // #z4: las APIs OpenAI solo mandan `usage` en el último trozo si se lo
    // pide stream_options; sin esto no habría tokens que contabilizar.
    // (Anthropic ya manda usage en message_delta sin pedir nada.)
    ...(stream && conUso ? { stream_options: { include_usage: true } } : {}),
    ...(p.herramientas?.length
      ? {
          tools: p.herramientas.map(h => ({
            type: 'function',
            function: { name: h.nombre, description: h.descripcion, parameters: h.parametros },
          })),
        }
      : {}),
    ...(p.sistema ? { messages: [{ role: 'system', content: p.sistema }, ...mensajes] } : { messages: mensajes }),
  }
}

function textoDeRespuesta(proveedor: ProveedorIA, json: Record<string, unknown>): string {
  if (proveedor.formato === 'anthropic') {
    const contenido = json.content
    if (!Array.isArray(contenido)) return ''
    const primero = contenido[0] as { text?: unknown } | undefined
    return typeof primero?.text === 'string' ? primero.text : ''
  }

  const choices = json.choices
  if (!Array.isArray(choices)) return ''
  const mensaje = (choices[0] as { message?: { content?: unknown } } | undefined)?.message?.content
  if (typeof mensaje === 'string') return mensaje
  if (Array.isArray(mensaje)) {
    return mensaje.map(p => (p as { text?: unknown })?.text ?? '').join('\n')
  }
  return ''
}

/**
 * ¿La respuesta se cortó por límite de tokens? (para avisar en la UI)
 * Anthropic → `stop_reason: max_tokens`; OpenAI-compat → `finish_reason: length`.
 */
export function estaTruncado(proveedor: ProveedorIA, json: Record<string, unknown>): boolean {
  if (proveedor.formato === 'anthropic') return json.stop_reason === 'max_tokens'
  const choices = json.choices
  if (!Array.isArray(choices)) return false
  return (choices[0] as { finish_reason?: string } | undefined)?.finish_reason === 'length'
}

/**
 * Lanza la petición por la cadena hasta que alguien responda.
 * Devuelve null si ningún proveedor está configurado o si todos fallan
 * (nunca lanza: el caller decide qué mostrar).
 */
export async function pedirIA(
  p: PeticionIA,
  opciones?: { pagaPrimero?: boolean }
): Promise<{ texto: string; proveedor: SlotIA; truncado: boolean } | null> {
  const proveedores = cadenaIA(opciones)
  if (proveedores.length === 0) return null

  const timeout = Number(process.env.IA_TIMEOUT_MS) > 0
    ? Number(process.env.IA_TIMEOUT_MS)
    : TIMEOUT_POR_DEFECTO_MS

  for (const proveedor of proveedores) {
    const inicio = Date.now()
    try {
      const respuesta = await fetch(endpoint(proveedor), {
        method: 'POST',
        headers: cabeceras(proveedor, p.sesion),
        body: JSON.stringify(cuerpo(proveedor, p)),
        // Timeout por slot: un primado lento/caído salta al siguiente enseguida
        signal: AbortSignal.timeout(proveedor.timeoutMs ?? timeout),
      })

      if (!respuesta.ok) {
        // Solo el código: el cuerpo puede contener datos del usuario
        console.error(`IA[${proveedor.slot}]: HTTP ${respuesta.status}`)
        registrarMetricaIA({ slot: proveedor.slot, modo: 'json', ms: Date.now() - inicio, trozos: 0, ok: false, error: `HTTP ${respuesta.status}` })
        continue
      }

      const json = await respuesta.json() as Record<string, unknown>
      const texto = textoDeRespuesta(proveedor, json).trim()
      if (!texto) {
        console.error(`IA[${proveedor.slot}]: respuesta vacía`)
        registrarMetricaIA({ slot: proveedor.slot, modo: 'json', ms: Date.now() - inicio, trozos: 0, ok: false, error: 'respuesta vacía' })
        continue
      }
      registrarMetricaIA({ slot: proveedor.slot, modo: 'json', ms: Date.now() - inicio, trozos: 0, tokens: tokensDeUsage(json.usage), ok: true })
      return { texto, proveedor: proveedor.slot, truncado: estaTruncado(proveedor, json) }
    } catch (e) {
      // Sin red, timeout, Ollama apagado… → siguiente proveedor
      console.error(`IA[${proveedor.slot}]: fallo`, e instanceof Error ? e.name : typeof e)
      registrarMetricaIA({ slot: proveedor.slot, modo: 'json', ms: Date.now() - inicio, trozos: 0, ok: false, error: e instanceof Error ? e.name : typeof e })
      continue
    }
  }

  return null
}

// ============================================================
// STREAMING (respuesta en directo, token a token)
// ============================================================

/** Mismos formatos y límite que /api/ocr-image (consistencia en toda la app) */
const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const TAMANO_MAXIMO_IMAGEN_BYTES = 5 * 1024 * 1024

/**
 * Extrae mime y base64 de la foto adjunta al chat validándola:
 * solo jpeg/png/webp/gif y máximo5 MB (mismos criterios que el OCR).
 * Devuelve null si no es una data URL válida.
 */
export function validarImagenChat(dataUrl: string): { mime: string; base64: string } | null {
  const coincide = dataUrl.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([\s\S]+)$/)
  if (!coincide) return null
  const mime = coincide[1]!
  const base64 = coincide[2]!.replace(/\s/g, '')
  if (!(TIPOS_IMAGEN as string[]).includes(mime)) return null
  if (base64.length > TAMANO_MAXIMO_IMAGEN_BYTES * (4 / 3)) return null
  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) return null
  return { mime, base64 }
}

export interface ResultadoSSE {
  /** La respuesta se cortó por límite de tokens (stop_reason/finish_reason) */
  truncado: boolean
  /** ¿Ha llegado algún token? (si no, el caller puede reintentar) */
  conTokens: boolean
  /** Herramientas pedidas por el modelo durante el stream (function calling) */
  toolCalls?: LlamadaHerramienta[]
  /** Tokens de SALIDA que reportó el proveedor en `usage` (si los envía) (#z4) */
  tokens?: number
}

/**
 * Extrae los tokens de SALIDA de un `usage` (Anthropic `output_tokens`,
 * OpenAI-compat `completion_tokens`). Devuelve0 si el proveedor no los da.
 */
function tokensDeUsage(usage: unknown): number {
  if (!usage || typeof usage !== 'object') return 0
  const u = usage as { output_tokens?: unknown; completion_tokens?: unknown }
  const n = typeof u.output_tokens === 'number' ? u.output_tokens
    : typeof u.completion_tokens === 'number' ? u.completion_tokens
    : 0
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/**
 * Lee un stream SSE de un proveedor e invoca `onToken` con cada trozo de texto.
 * - OpenAI-compat: `data: {"choices":[{"delta":{"content":"…"},"finish_reason":"length"}]}` y `data: [DONE]`.
 * - Anthropic: `data: {"type":"content_block_delta","delta":{"text":"…"}}` y `message_delta.stop_reason`.
 * Nunca lanza por datos malformados: una línea rara se ignora.
 */
export async function leerSSE(
  cuerpo: ReadableStream<Uint8Array>,
  formato: FormatoIA,
  onToken: (token: string) => void,
): Promise<ResultadoSSE> {
  const lector = cuerpo.getReader()
  const decodificador = new TextDecoder()
  let buffer = ''
  let truncado = false
  let conTokens = false
  /** Tokens de salida reportados por el proveedor (#z4) */
  let tokens = 0
  /** Acumulador por índice: OpenAI envía los trozos de tool_calls por `index` */
  const llamadas: LlamadaHerramienta[] = []

  const procesarLinea = (linea: string) => {
    const recorte = linea.trim()
    if (!recorte.startsWith('data:')) return
    const datos = recorte.slice(5).trim()
    if (datos === '[DONE]') return
    let json: Record<string, unknown>
    try {
      json = JSON.parse(datos) as Record<string, unknown>
    } catch {
      return // línea incompleta o rara: se ignora
    }

    if (formato === 'openai') {
      const choices = json.choices
      if (!Array.isArray(choices)) return
      const opcion = choices[0] as {
        delta?: { content?: unknown; tool_calls?: unknown }
        finish_reason?: string
      } | undefined
      if (typeof opcion?.delta?.content === 'string' && opcion.delta.content) {
        onToken(opcion.delta.content)
        conTokens = true
      }
      const trozos = opcion?.delta?.tool_calls
      if (Array.isArray(trozos)) {
        for (const trozo of trozos) {
          const t = trozo as {
            index?: number
            id?: string
            function?: { name?: string; arguments?: string }
          }
          const i = typeof t.index === 'number' ? t.index : llamadas.length
          const acumulada = llamadas[i] ?? (llamadas[i] = { id: '', nombre: '', argumentos: '' })
          if (typeof t.id === 'string' && t.id) acumulada.id = t.id
          if (typeof t.function?.name === 'string' && t.function.name) acumulada.nombre = t.function.name
          if (typeof t.function?.arguments === 'string') acumulada.argumentos += t.function.arguments
        }
      }
      if (opcion?.finish_reason === 'length') truncado = true
      // Algunos proveedores mandan `usage` en el último trozo (#z4)
      tokens = tokensDeUsage(json.usage) || tokens
      return
    }

    // Anthropic
    if (json.type === 'content_block_delta') {
      const delta = json.delta as { text?: unknown } | undefined
      if (typeof delta?.text === 'string' && delta.text) {
        onToken(delta.text)
        conTokens = true
      }
    } else if (json.type === 'message_delta') {
      const stop = (json.delta as { stop_reason?: unknown } | undefined)?.stop_reason
      if (stop === 'max_tokens') truncado = true
      // message_delta lleva el uso final (output_tokens) (#z4)
      tokens = tokensDeUsage(json.usage) || tokens
    }
  }

  try {
    for (;;) {
      const { done, value } = await lector.read()
      if (done) break
      buffer += decodificador.decode(value, { stream: true })
      const lineas = buffer.split('\n')
      buffer = lineas.pop() ?? '' // la última puede estar incompleta
      for (const linea of lineas) procesarLinea(linea)
    }
    buffer += decodificador.decode()
    if (buffer) procesarLinea(buffer)
  } finally {
    lector.releaseLock()
  }

  return {
    truncado,
    conTokens,
    ...(tokens > 0 ? { tokens } : {}),
    ...(llamadas.filter(l => l.nombre).length > 0 ? { toolCalls: llamadas.filter(l => l.nombre) } : {}),
  }
}

export interface ResultadoStreaming {
  proveedor: SlotIA
  truncado: boolean
  /** Se cortó la conexión a mitad (el texto emitido es parcial) */
  parcial?: boolean
  /** Herramientas pedidas por el modelo (function calling) */
  toolCalls?: LlamadaHerramienta[]
}

type Intento =
  | { estado: 'hecho'; res: ResultadoStreaming }
  | { estado: 'sin-tokens' }
  | { estado: 'fallo' }

/**
 * Como `pedirIA` pero emitiendo cada token por `onToken` en directo.
 * Recorre la cadena igual: un proveedor vacío se salta; si falla antes de
 * emitir nada, pasa al siguiente. Si falla a MITAD de un stream ya emitido,
 * NO reintenta (evitaría texto duplicado) y marca `parcial`.
 *
 * Si se piden `herramientas` y el proveedor las rechaza (HTTP 400) o falla
 * antes de emitir, se repite ESE MISMO proveedor sin herramientas: un
 * proveedor sin function calling sigue sirviendo para responder.
 * Devuelve null si nadie responde (nunca lanza).
 */
export async function pedirIACorriendo(
  p: PeticionIA,
  onToken: (token: string) => void,
  opciones?: { pagaPrimero?: boolean }
): Promise<ResultadoStreaming | null> {
  const proveedores = cadenaIA(opciones)
  if (proveedores.length === 0) return null

  const timeout = Number(process.env.IA_TIMEOUT_MS) > 0
    ? Number(process.env.IA_TIMEOUT_MS)
    : TIMEOUT_POR_DEFECTO_MS

  for (const proveedor of proveedores) {
    const intentar = async (conHerramientas: boolean, conUso = true): Promise<Intento> => {
      let emitidos = 0
      const inicio = Date.now()
      const peticion: PeticionIA = conHerramientas ? p : { ...p, herramientas: undefined }
      try {
        const respuesta = await fetch(endpoint(proveedor), {
          method: 'POST',
          headers: cabeceras(proveedor, p.sesion),
          body: JSON.stringify(cuerpo(proveedor, peticion, true, conUso)),
          signal: AbortSignal.timeout(proveedor.timeoutMs ?? timeout),
        })

        if (!respuesta.ok) {
          // Un proveedor que rechaza `stream_options` (HTTP400) se repite SIN
          // pedir usage: se pierde el recuento de tokens, no la respuesta (#z4).
          // Si van tools, el reintento sin tools de abajo se encarga primero.
          if (respuesta.status === 400 && conUso && !conHerramientas && proveedor.formato === 'openai') {
            return intentar(conHerramientas, false)
          }
          console.error(`IA[${proveedor.slot}]: HTTP ${respuesta.status}`)
          registrarMetricaIA({ slot: proveedor.slot, modo: 'stream', ms: Date.now() - inicio, trozos: 0, ok: false, error: `HTTP ${respuesta.status}` })
          return { estado: 'fallo' }
        }
        if (!respuesta.body) {
          console.error(`IA[${proveedor.slot}]: sin cuerpo`)
          registrarMetricaIA({ slot: proveedor.slot, modo: 'stream', ms: Date.now() - inicio, trozos: 0, ok: false, error: 'sin cuerpo' })
          return { estado: 'fallo' }
        }

        const leido = await leerSSE(respuesta.body, proveedor.formato, token => {
          emitidos++
          onToken(token)
        })

        // Un modelo puede responder SOLO con tool_calls (sin texto): cuenta
        if (!leido.conTokens && !leido.toolCalls?.length) {
          console.error(`IA[${proveedor.slot}]: stream sin tokens`)
          registrarMetricaIA({ slot: proveedor.slot, modo: 'stream', ms: Date.now() - inicio, trozos: emitidos, ok: false, error: 'stream sin tokens' })
          return { estado: 'sin-tokens' }
        }
        registrarMetricaIA({ slot: proveedor.slot, modo: 'stream', ms: Date.now() - inicio, trozos: emitidos, tokens: leido.tokens ?? 0, ok: true })
        return {
          estado: 'hecho',
          res: {
            proveedor: proveedor.slot,
            truncado: leido.truncado,
            ...(leido.toolCalls ? { toolCalls: leido.toolCalls } : {}),
          },
        }
      } catch (e) {
        if (emitidos > 0) {
          // Ya se ha mostrado parte de esta respuesta: no se cambia de proveedor
          registrarMetricaIA({ slot: proveedor.slot, modo: 'stream', ms: Date.now() - inicio, trozos: emitidos, ok: false, error: 'corte a mitad' })
          return { estado: 'hecho', res: { proveedor: proveedor.slot, truncado: false, parcial: true } }
        }
        console.error(`IA[${proveedor.slot}]: fallo`, e instanceof Error ? e.name : typeof e)
        registrarMetricaIA({ slot: proveedor.slot, modo: 'stream', ms: Date.now() - inicio, trozos: 0, ok: false, error: e instanceof Error ? e.name : typeof e })
        return { estado: 'fallo' }
      }
    }

    let intento = await intentar(Boolean(p.herramientas?.length))
    if (intento.estado !== 'hecho' && p.herramientas?.length) {
      // El proveedor puede no soportar tools: se le vuelve a preguntar sin ellas
      intento = await intentar(false)
    }
    if (intento.estado === 'hecho') return intento.res
  }

  return null
}
