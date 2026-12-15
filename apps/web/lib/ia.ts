// ============================================================
// CLIENTE DE IA UNIFICADO CON CADENA DE PROVEEDORES
//
// Objetivo: poder funcionar gratis a diario, y encender un proveedor de pago
// (OpenCode Go, Anthropic…) en los meses que se pague, sin tocar código.
//
// Slots configurables por env (cada uno: URL + clave + modelo):
//   IA_PAGA_*    OpenCode Go / Anthropic / OpenAI…
//   IA_GRATIS_*  Groq / OpenRouter / cualquier compatible OpenAI
//   IA_LOCAL_*   Ollama en tu PC (por defecto http://localhost:11434/v1)
//
// Orden de intento: IA_CADENA (por defecto "paga,gratis,local").
// Un slot vacío se salta; si uno falla (401/429/sin red) se pasa al siguiente.
// Así: si pagas OpenCode Go → se usa el primero; si no, gratis; local de respaldo.
// ============================================================

export type FormatoIA = 'anthropic' | 'openai'
export type SlotIA = 'paga' | 'gratis' | 'local'

export interface ProveedorIA {
  slot: SlotIA
  /** URL raíz del proveedor (sin el sufijo del endpoint) */
  url: string
  clave: string
  modelo: string
  formato: FormatoIA
}

export interface MensajeIA {
  rol: 'user' | 'assistant'
  contenido: string
}

export interface PeticionIA {
  sistema?: string
  mensajes: MensajeIA[]
  /** Imagen adjunta al último mensaje del usuario (base64 sin el prefijo data:) */
  imagen?: { mime: string; base64: string }
  maxTokens?: number
  /** ID de sesión estable (OpenCode lo pide para enrutar y cachear) */
  sesion?: string
}

const TIMEOUT_POR_DEFECTO_MS = 45_000
const CADENA_POR_DEFECTO = 'paga,gratis,local'

function entornoSlot(slot: SlotIA): Record<string, string | undefined> {
  const s = slot.toUpperCase()
  return {
    url: process.env[`IA_${s}_URL`],
    clave: process.env[`IA_${s}_KEY`],
    modelo: process.env[`IA_${s}_MODELO`],
    formato: process.env[`IA_${s}_FORMATO`],
  }
}

/**
 * Proveedores configurados, en el orden de `IA_CADENA`.
 * - Anthropic sigue funcionando solo con `ANTHROPIC_API_KEY` (retrocompatibilidad).
 * - En local, `IA_LOCAL_KEY` es opcional (Ollama no valida la clave).
 */
export function cadenaIA(): ProveedorIA[] {
  const orden = (process.env.IA_CADENA ?? CADENA_POR_DEFECTO)
    .split(',')
    .map(x => x.trim().toLowerCase())
    .filter((x): x is SlotIA => x === 'paga' || x === 'gratis' || x === 'local')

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
        formato: 'anthropic',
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
      formato,
    })
  }

  return proveedores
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

function cuerpo(proveedor: ProveedorIA, p: PeticionIA): unknown {
  const maxTokens = p.maxTokens ?? 1500
  const ultimoUser = p.mensajes[p.mensajes.length - 1]

  if (proveedor.formato === 'anthropic') {
    const content: unknown[] = []
    if (p.imagen && ultimoUser?.rol === 'user') {
      content.push({ type: 'image', source: { type: 'base64', media_type: p.imagen.mime, data: p.imagen.base64 } })
    }
    content.push({ type: 'text', text: ultimoUser?.contenido ?? '' })

    return {
      model: proveedor.modelo,
      max_tokens: maxTokens,
      ...(p.sistema ? { system: p.sistema } : {}),
      messages: p.mensajes.map((m, i) =>
        i === p.mensajes.length - 1 && m.rol === 'user'
          ? { role: 'user', content }
          : { role: m.rol, content: m.contenido }
      ),
    }
  }

  // Compatible con OpenAI
  const mensajes = p.mensajes.map((m, i) => {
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
    model: proveedor.modelo,
    max_tokens: maxTokens,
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
 * Lanza la petición por la cadena hasta que alguien responda.
 * Devuelve null si ningún proveedor está configurado o si todos fallan
 * (nunca lanza: el caller decide qué mostrar).
 */
export async function pedirIA(p: PeticionIA): Promise<{ texto: string; proveedor: SlotIA } | null> {
  const proveedores = cadenaIA()
  if (proveedores.length === 0) return null

  const timeout = Number(process.env.IA_TIMEOUT_MS) > 0
    ? Number(process.env.IA_TIMEOUT_MS)
    : TIMEOUT_POR_DEFECTO_MS

  for (const proveedor of proveedores) {
    try {
      const respuesta = await fetch(endpoint(proveedor), {
        method: 'POST',
        headers: cabeceras(proveedor, p.sesion),
        body: JSON.stringify(cuerpo(proveedor, p)),
        signal: AbortSignal.timeout(timeout),
      })

      if (!respuesta.ok) {
        // Solo el código: el cuerpo puede contener datos del usuario
        console.error(`IA[${proveedor.slot}]: HTTP ${respuesta.status}`)
        continue
      }

      const json = await respuesta.json() as Record<string, unknown>
      const texto = textoDeRespuesta(proveedor, json).trim()
      if (!texto) {
        console.error(`IA[${proveedor.slot}]: respuesta vacía`)
        continue
      }
      return { texto, proveedor: proveedor.slot }
    } catch (e) {
      // Sin red, timeout, Ollama apagado… → siguiente proveedor
      console.error(`IA[${proveedor.slot}]: fallo`, e instanceof Error ? e.name : typeof e)
      continue
    }
  }

  return null
}
