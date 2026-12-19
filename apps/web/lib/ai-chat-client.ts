// ============================================================
// CLIENTE DEL CHAT DE IA (por el navegador)
//
// Habla con POST /api/ai/chat y soporta los dos modos:
// - stream:true → SSE (`data: {token}` … `data: {fin, respuesta, …}`)
// - sin stream  → JSON completo `{ respuesta, proveedor, truncado }`
//
// El SSE es opcional: si el servidor responde JSON (p. ej. un error previo),
// se emite el texto entero de una vez y el caller no nota la diferencia.
// ============================================================

export interface AccionPendiente {
  /** Herramienta de escritura solicitada por el modelo */
  herramienta: string
  /** Argumentos ya validados en servidor */
  argumentos: Record<string, unknown>
  /** Texto legible para el diálogo de confirmación */
  descripcion: string
}

export interface RespuestaChat {
  respuesta: string
  /** Slot que respondió (badge): 'paga' | 'cloudflare' | 'gratis' | 'local' */
  proveedor: string | null
  /** La respuesta se cortó por límite de tokens */
  truncado: boolean
  /** Se cortó la conexión a mitad de stream */
  parcial?: boolean
  /** El asistente pide ejecutar una acción: hay que confirmarla en la UI */
  requiereConfirmacion?: boolean
  accion?: AccionPendiente
  /** Preguntas de seguimiento propuestas al final de la respuesta */
  sugerencias?: string[]
  /** id de la fila en chat_historial (para el 👍/👎, #18) */
  mensajeId?: string
  /** CSV preparado por exportar_facturas (#n): nombre y filas para descargarlo */
  descarga?: { nombre: string; filas: string[][] }
}

export interface PeticionChat {
  mensaje: string
  historial?: { role: string; content: string }[]
  contexto?: string
  ruta?: string
  idioma?: string
  /** Foto adjunta como data URL (jpeg/png/webp/gif, máx. 5 MB) */
  imagen?: string
  /** Usar la IA de pago la primera ("opencode #1", requiere permiso en servidor) */
  pagaPrimero?: boolean
  /** El usuario ha confirmado una acción pendiente → el servidor la ejecuta */
  confirmarAccion?: { herramienta: string; argumentos: Record<string, unknown> }
}

/**
 * Envía una pregunta al asistente.
 * - `onToken` recibe cada trozo de texto en directo (solo en modo stream).
 * - Devuelve siempre la respuesta completa al final.
 * - Lanza Error con mensaje en español si la petición falla (403, 429…).
 */
export async function enviarChat(
  p: PeticionChat,
  onToken?: (token: string) => void
): Promise<RespuestaChat> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(p.pagaPrimero ? { 'x-ia-paga-primero': '1' } : {}),
    },
    body: JSON.stringify({ ...p, stream: Boolean(onToken) }),
  })

  if (!res.ok) {
    let detalle = 'Error de conexión'
    try {
      const err = await res.json() as { error?: string }
      if (err.error) detalle = err.error
    } catch { /* sin cuerpo JSON */ }
    throw new Error(detalle)
  }

  const tipo = res.headers.get('content-type') ?? ''
  if (!tipo.includes('text/event-stream')) {
    const json = await res.json() as RespuestaChat
    onToken?.(json.respuesta)
    return json
  }

  if (!res.body) throw new Error('Respuesta sin cuerpo')

  const lector = res.body.getReader()
  const decodificador = new TextDecoder()
  let buffer = ''
  let respuesta = ''
  let final: RespuestaChat | null = null

  const procesarLinea = (linea: string) => {
    const recorte = linea.trim()
    if (!recorte.startsWith('data:')) return
    const datos = recorte.slice(5).trim()
    if (!datos || datos === '[DONE]') return
    let json: Record<string, unknown>
    try {
      json = JSON.parse(datos) as Record<string, unknown>
    } catch {
      return
    }
    if (typeof json.token === 'string') {
      respuesta += json.token
      onToken?.(json.token)
    } else if (json.fin === true) {
      final = {
        respuesta: typeof json.respuesta === 'string' ? json.respuesta : respuesta,
        proveedor: typeof json.proveedor === 'string' ? json.proveedor : null,
        truncado: json.truncado === true,
        parcial: json.parcial === true,
        requiereConfirmacion: json.requiereConfirmacion === true,
        ...(Array.isArray(json.sugerencias)
          ? { sugerencias: (json.sugerencias as unknown[]).filter((s): s is string => typeof s === 'string' && s.length > 0).slice(0, 3) }
          : {}),
        ...(json.accion && typeof json.accion === 'object' ? { accion: json.accion as AccionPendiente } : {}),
        ...(typeof json.mensajeId === 'string' && json.mensajeId ? { mensajeId: json.mensajeId } : {}),
        ...(json.descarga && typeof json.descarga === 'object'
          ? (() => {
              const d = json.descarga as { nombre?: unknown; filas?: unknown }
              return typeof d.nombre === 'string' && Array.isArray(d.filas)
                ? { descarga: { nombre: d.nombre, filas: d.filas as string[][] } }
                : {}
            })()
          : {}),
      }
    }
  }

  try {
    for (;;) {
      const { done, value } = await lector.read()
      if (done) break
      buffer += decodificador.decode(value, { stream: true })
      const lineas = buffer.split('\n')
      buffer = lineas.pop() ?? ''
      for (const linea of lineas) procesarLinea(linea)
    }
    buffer += decodificador.decode()
    if (buffer) procesarLinea(buffer)
  } finally {
    lector.releaseLock()
  }

  if (!final) throw new Error('La respuesta se cortó inesperadamente. Inténtalo de nuevo.')
  return final
}

/**
 * 👍/👎 de una respuesta (#18). `pregunta` solo viaja para el registro de
 * preguntas fallidas (no se guarda en la BD).
 */
export async function enviarFeedback(
  mensajeId: string,
  valor: 'util' | 'no_util',
  pregunta?: string
): Promise<void> {
  const res = await fetch('/api/ai/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mensajeId, valor, ...(pregunta ? { pregunta } : {}) }),
  })
  if (!res.ok) throw new Error('No se ha podido guardar tu valoración')
}

  /** Borra TODO el historial de chat del perfil en el servidor (#22, RGPD) */
export async function borrarHistorialChat(): Promise<number> {
  const res = await fetch('/api/ai/chat', { method: 'DELETE' })
  if (!res.ok) throw new Error('No se ha podido borrar el historial')
  const data = await res.json() as { mensajes?: number }
  return Number(data.mensajes ?? 0)
}

/** Últimos mensajes guardados en el servidor (para reanudar el chat, #l) */
export interface MensajeHistorial {
  role: 'user' | 'assistant'
  content: string
  creadoEn: string
}

export async function cargarHistorialChat(limite = 50): Promise<MensajeHistorial[]> {
  const res = await fetch(`/api/ai/historial?limite=${limite}`)
  if (!res.ok) throw new Error('No se ha podido cargar el historial')
  const data = await res.json() as { data?: MensajeHistorial[] }
  return Array.isArray(data.data) ? data.data : []
}
