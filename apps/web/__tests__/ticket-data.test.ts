import { describe, it, expect, afterEach } from 'vitest'
import { montarDatosTicket } from '@/lib/ticket-data'
import { parsearRespuestaIA, esLecturaPocoFiable, hayIADisponible } from '@/lib/ocr'
import { cadenaIA, pedirIA, pedirIACorriendo, leerSSE, pagaPrimeroPermitido, pagaPrimeroSolicitado, estaTruncado, validarImagenChat } from '@/lib/ia'
import { HERRAMIENTAS, esEscritura, validarArgumentos, descripcionAccion } from '@/lib/ia-herramientas'

const CLAVES_IA = [
  'ANTHROPIC_API_KEY', 'IA_CADENA', 'IA_TIMEOUT_MS', 'IA_PAGA_PRIMERO_CORREOS',
  'IA_PAGA_URL', 'IA_PAGA_KEY', 'IA_PAGA_MODELO', 'IA_PAGA_FORMATO',
  'IA_GRATIS_URL', 'IA_GRATIS_KEY', 'IA_GRATIS_MODELO', 'IA_GRATIS_MODELO_CHAT',
  'IA_LOCAL_URL', 'IA_LOCAL_KEY', 'IA_LOCAL_MODELO',
  'IA_CLOUDFLARE_URL', 'IA_CLOUDFLARE_KEY', 'IA_CLOUDFLARE_MODELO', 'IA_CLOUDFLARE_TIMEOUT_MS',
]
let entornoPrevio: Record<string, string | undefined> = {}

afterEach(() => {
  for (const clave of CLAVES_IA) {
    if (entornoPrevio[clave] === undefined) delete process.env[clave]
    else process.env[clave] = entornoPrevio[clave]
  }
})

function fijarEntorno(valores: Record<string, string | undefined>) {
  entornoPrevio = Object.fromEntries(CLAVES_IA.map(k => [k, process.env[k]]))
  for (const clave of CLAVES_IA) delete process.env[clave]
  for (const [k, v] of Object.entries(valores)) process.env[k] = v
}

describe('montarDatosTicket — reglas de negocio verificadas con tickets reales', () => {
  it('ticket1: el total es lo pagado y el precio queda como descuento (bonos)', () => {
    const { datos, aviso } = montarDatosTicket({
      emisorReceptor: "TIENDA TIPO: 'EL COMERCIO DE PRUEBA'",
      fechaEmision: '2026-06-19',
      total: 57.75,          // precio de venta IVA incluido
      importePagado: 37.75,  // tras DESCUENTO BONOS (20 €)
      iva: null,
      baseImponible: null,
    })
    expect(datos.total).toBe(37.75)
    expect(datos.precioTotal).toBe(57.75)
    expect(datos.descuentoPorcentaje).toBeCloseTo(34.63, 1)
    expect(datos.fecha).toBe('2026-06-19')
    expect(datos.proveedor).toContain('COMERCIO DE PRUEBA')
    // sin base leída: se deriva con el21%
    expect(datos.baseImponible).toBeCloseTo(31.2, 1)
    expect(datos.iva).toBeCloseTo(6.55, 1)
    expect(datos.ivaPorcentaje).toBe(21)
    expect(aviso).not.toContain('fecha')
  })

  it('ticket4: tabla de IVA con tipo mixto → % efectivo, no21 fijo', () => {
    const { datos } = montarDatosTicket({
      baseImponible: 29.11,
      total: 32.68,
      iva: null,
      fechaEmision: null,
      emisorReceptor: null,
    })
    expect(datos.total).toBe(32.68)
    expect(datos.baseImponible).toBe(29.11)
    expect(datos.iva).toBe(3.57)
    expect(datos.ivaPorcentaje).toBe(12)
  })

  it('ticket2: IVA leído (4%) y pagado igual al total → sin descuento', () => {
    const { datos } = montarDatosTicket({
      baseImponible: 19.15,
      total: 19.94,
      importePagado: 19.94,
      iva: 4,
    })
    expect(datos.total).toBe(19.94)
    expect(datos.ivaPorcentaje).toBe(4)
    expect(datos.descuentoPorcentaje).toBe(0)
    expect(datos.baseImponible).toBe(19.15)
  })

  it('ticket5: nada legible → aviso claro y sin datos inventados', () => {
    const { datos, aviso } = montarDatosTicket({
      emisorReceptor: null,
      fechaEmision: null,
      total: null,
      baseImponible: null,
    })
    expect(datos.total).toBe(0)
    expect(datos.baseImponible).toBe(0)
    expect(datos.proveedor).toBe('')
    expect(aviso).toContain('No se ha podido leer ningún dato')
  })

  it('si falta la fecha se avisa en vez de darla por buena', () => {
    const { aviso } = montarDatosTicket({ total: 10, fechaEmision: null, emisorReceptor: 'X' })
    expect(aviso).toContain('No se ha leído la fecha')
  })

  it('el efectivo entregado no manda sobre el total (ticket5:255,08 con300 de efectivo)', () => {
    const { datos } = montarDatosTicket({ total: 255.08, importePagado: 300 })
    expect(datos.total).toBe(255.08) // no300
    expect(datos.precioTotal).toBe(255.08)
    expect(datos.descuentoPorcentaje).toBe(0)
    expect(datos.baseImponible).toBeCloseTo(210.81, 1)
  })

  it('la fuente "ia" se respeta y la lectura pobre activa el fallback', () => {
    expect(montarDatosTicket({ total: 5, fuente: 'ia' }).fuente).toBe('ia')
    expect(montarDatosTicket({ total: 5 }).fuente).toBe('ocr')
    expect(esLecturaPocoFiable({ total: null, baseImponible: null } as never)).toBe(true)
    expect(esLecturaPocoFiable({ total: 12, baseImponible: null } as never)).toBe(false)
  })
})

describe('parsearRespuestaIA — JSON de Claude', () => {
  it('extrae los campos y descarta los inválidos', () => {
    const texto = 'Aquí tienes el resultado:\n```json\n' + JSON.stringify({
      numero: 'F-123',
      emisorReceptor: 'PANADERIA LA ESPAÑOLA',
      nifContraparte: 'B12345678',
      fechaEmision: '2026-03-15',
      baseImponible: 2.15,
      iva: 21,
      total: 2.6,
      importePagado: null,
      lineas: [
        { cantidad: 1, descripcion: 'Pan batido', importe: 1.2 },
        { cantidad: 'uno', descripcion: '', importe: 99 },
      ],
    }) + '\n```'
    const r = parsearRespuestaIA(texto)
    expect(r).not.toBeNull()
    expect(r!.emisorReceptor).toBe('PANADERIA LA ESPAÑOLA')
    expect(r!.fechaEmision).toBe('2026-03-15')
    expect(r!.total).toBe(2.6)
    expect(r!.lineas).toHaveLength(1) // la línea sin descripción se descarta
    expect(r!.lineas[0]).toEqual({ cantidad: 1, descripcion: 'Pan batido', importe: 1.2 })
  })

  it('descarta fechas imposibles y respuestas sin JSON', () => {
    expect(parsearRespuestaIA('no tengo datos')).toBeNull()
    expect(parsearRespuestaIA('{"fechaEmision":"ayer","total":10}')!.fechaEmision).toBeNull()
    expect(parsearRespuestaIA('{"total":"diez"}')!.total).toBeNull()
  })
})

describe('cadenaIA / hayIADisponible — proveedor configurable', () => {
  it('sin nada configurado no hay IA', () => {
    fijarEntorno({})
    expect(hayIADisponible()).toBe(false)
    expect(cadenaIA()).toEqual([])
  })

  it('Anthropic sigue funcionando solo con ANTHROPIC_API_KEY (retrocompatibilidad)', () => {
    fijarEntorno({ ANTHROPIC_API_KEY: 'sk-ant-test' })
    expect(hayIADisponible()).toBe(true)
    const cadena = cadenaIA()
    expect(cadena).toHaveLength(1)
    expect(cadena[0]).toMatchObject({ slot: 'paga', formato: 'anthropic', url: 'https://api.anthropic.com/v1' })
  })

  it('slot gratis (Groq) con URL + clave + modelo', () => {
    fijarEntorno({
      IA_GRATIS_URL: 'https://api.groq.com/openai/v1',
      IA_GRATIS_KEY: 'gsk_test',
      IA_GRATIS_MODELO: 'qwen/qwen3.8-27b',
    })
    expect(hayIADisponible()).toBe(true)
    expect(cadenaIA()[0]).toMatchObject({ slot: 'gratis', formato: 'openai' })
  })

  it('slot local sin modelo no cuenta (falta configuración)', () => {
    fijarEntorno({ IA_LOCAL_URL: 'http://localhost:11434/v1' })
    expect(hayIADisponible()).toBe(false)
  })

  it('slot local: la clave es opcional (Ollama no la valida)', () => {
    fijarEntorno({
      IA_LOCAL_URL: 'http://localhost:11434/v1',
      IA_LOCAL_MODELO: 'qwen2.5vl:7b',
    })
    const cadena = cadenaIA()
    expect(cadena).toHaveLength(1)
    expect(cadena[0]).toMatchObject({ slot: 'local', clave: 'ollama' })
  })

  it('respeta IA_CADENA y salta los slots vacíos (el "mix" al pagar)', () => {
    fijarEntorno({
      IA_CADENA: 'paga,gratis,local',
      IA_GRATIS_URL: 'https://api.groq.com/openai/v1',
      IA_GRATIS_KEY: 'gsk_test',
      IA_GRATIS_MODELO: 'qwen/qwen3.8-27b',
      IA_LOCAL_URL: 'http://localhost:11434/v1',
      IA_LOCAL_MODELO: 'qwen2.5vl:7b',
    })
    // "paga" está vacío → se salta y quedan gratis y local, en ese orden
    expect(cadenaIA().map(p => p.slot)).toEqual(['gratis', 'local'])

    // Cuando se paga OpenCode Go, solo hay que rellenar IA_PAGA_* y pasa a primero
    fijarEntorno({
      IA_CADENA: 'paga,gratis,local',
      IA_PAGA_URL: 'https://opencode.ai/inference/go/openai/v1',
      IA_PAGA_KEY: 'oc_sk_test',
      IA_PAGA_MODELO: 'deepseek-v4.1-flash',
      IA_GRATIS_URL: 'https://api.groq.com/openai/v1',
      IA_GRATIS_KEY: 'gsk_test',
      IA_GRATIS_MODELO: 'qwen/qwen3.8-27b',
    })
    expect(cadenaIA().map(p => p.slot)).toEqual(['paga', 'gratis'])
  })

  it('admite cualquier nombre de slot (p. ej. cloudflare) con su timeout', () => {
    fijarEntorno({
      IA_CADENA: 'paga,cloudflare,gratis,local',
      IA_CLOUDFLARE_URL: 'https://api.cloudflare.com/client/v4/accounts/abc123/ai/v1',
      IA_CLOUDFLARE_KEY: 'cf_test',
      IA_CLOUDFLARE_MODELO: '@cf/meta/llama-3.2-11b-vision-instruct',
      IA_CLOUDFLARE_TIMEOUT_MS: '8000',
      IA_GRATIS_URL: 'https://openrouter.ai/api/v1',
      IA_GRATIS_KEY: 'sk-or-test',
      IA_GRATIS_MODELO: 'nvidia/nemotron-3.5-super-vl:free',
    })

    const cadena = cadenaIA()
    // paga y local siguen vacíos → se saltan; cloudflare antes que openrouter
    expect(cadena.map(p => p.slot)).toEqual(['cloudflare', 'gratis'])
    expect(cadena[0]).toMatchObject({ formato: 'openai', timeoutMs: 8000 })
    // sin timeout propio → usa el global (45 s por defecto)
    expect(cadena[1]?.timeoutMs).toBe(45_000)
  })

  it('ignora nombres de slot inválidos y duplicados', () => {
    fijarEntorno({
      IA_CADENA: ' gratis , gratis, !raro, gratis',
      IA_GRATIS_URL: 'https://openrouter.ai/api/v1',
      IA_GRATIS_KEY: 'sk-or-test',
      IA_GRATIS_MODELO: 'nvidia/nemotron-3.5-super-vl:free',
    })
    expect(cadenaIA().map(p => p.slot)).toEqual(['gratis'])
  })

  it('el botón "opencode #1" adelanta la IA de pago, pero solo para correos autorizados', () => {
    const entorno = {
      IA_CADENA: 'cloudflare,gratis,local,paga',
      IA_PAGA_URL: 'https://opencode.ai/inference/go/openai/v1',
      IA_PAGA_KEY: 'oc_sk_test',
      IA_PAGA_MODELO: 'claude-haiku-5-5',
      IA_CLOUDFLARE_URL: 'https://api.cloudflare.com/client/v4/accounts/abc/ai/v1',
      IA_CLOUDFLARE_KEY: 'cf_test',
      IA_CLOUDFLARE_MODELO: '@cf/mistralai/mistral-small-3.1-24b-instruct',
      IA_GRATIS_URL: 'https://openrouter.ai/api/v1',
      IA_GRATIS_KEY: 'sk-or-test',
      IA_GRATIS_MODELO: 'nvidia/nemotron-3.5-super-vl:free',
    }

    // Por defecto el pago va el ULTIMO (no gastar si no hace falta)
    fijarEntorno(entorno)
    expect(cadenaIA().map(p => p.slot)).toEqual(['cloudflare', 'gratis', 'paga'])

    // Con la petición del botón, el pago pasa a ir el primero
    expect(cadenaIA({ pagaPrimero: true }).map(p => p.slot)).toEqual(['paga', 'cloudflare', 'gratis'])

    // La lista de correos vive en env (nunca en el código)
    fijarEntorno({ ...entorno, IA_PAGA_PRIMERO_CORREOS: 'ana@ejemplo.com, BORRA@EJEMPLO.COM' })
    expect(pagaPrimeroPermitido('ana@ejemplo.com')).toBe(true)
    expect(pagaPrimeroPermitido('  borra@ejemplo.com ')).toBe(true) // mayúsculas/espacios
    expect(pagaPrimeroPermitido('otro@ejemplo.com')).toBe(false)
    expect(pagaPrimeroPermitido(null)).toBe(false)

    fijarEntorno(entorno) // sin lista configurada → nadie
    expect(pagaPrimeroPermitido('ana@ejemplo.com')).toBe(false)
  })

  it('pagaPrimeroSolicitado lee la cabecera del botón', () => {
    expect(pagaPrimeroSolicitado(new Request('http://x'))).toBe(false)
    expect(pagaPrimeroSolicitado(new Request('http://x', { headers: { 'x-ia-paga-primero': '1' } }))).toBe(true)
    expect(pagaPrimeroSolicitado(new Request('http://x', { headers: { 'x-ia-paga-primero': 'no' } }))).toBe(false)
  })

  it('pedirIA pasa al siguiente proveedor si el primero falla', async () => {
    fijarEntorno({
      IA_CADENA: 'gratis,local',
      IA_GRATIS_URL: 'https://api.groq.com/openai/v1',
      IA_GRATIS_KEY: 'gsk_test',
      IA_GRATIS_MODELO: 'qwen/qwen3.8-27b',
      IA_LOCAL_URL: 'http://localhost:11434/v1',
      IA_LOCAL_MODELO: 'qwen2.5vl:7b',
    })

    const llamadas: string[] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (url: unknown) => {
      llamadas.push(String(url))
      if (String(url).includes('groq')) {
        return { ok: false, status: 429, json: async () => ({}) } as Response
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '{"total":10.5}' }, finish_reason: 'stop' }] }),
      } as Response
    }) as typeof fetch

    try {
      const r = await pedirIA({ mensajes: [{ rol: 'user', contenido: 'hola' }] })
      expect(r).toEqual({ texto: '{"total":10.5}', proveedor: 'local', truncado: false })
      expect(llamadas).toHaveLength(2)
    } finally {
      globalThis.fetch = original
    }
  })

  it('el chat puede usar modelo propio (IA_<SLOT>_MODELO_CHAT)', async () => {
    fijarEntorno({
      IA_CADENA: 'gratis',
      IA_GRATIS_URL: 'https://x.test/v1',
      IA_GRATIS_KEY: 'k',
      IA_GRATIS_MODELO: 'modelo-general',
      IA_GRATIS_MODELO_CHAT: 'modelo-chat',
    })

    const bodies: string[] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''))
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'ok' } }] }),
      } as Response
    }) as typeof fetch

    try {
      const conChat = await pedirIA({ mensajes: [{ rol: 'user', contenido: 'hola' }], modeloChat: true })
      expect(conChat?.texto).toBe('ok')
      expect(JSON.parse(bodies[0]!).model).toBe('modelo-chat')

      // Sin pedir modelo de chat → el general (OCR, FAQ, etc.)
      await pedirIA({ mensajes: [{ rol: 'user', contenido: 'hola' }] })
      expect(JSON.parse(bodies[1]!).model).toBe('modelo-general')
    } finally {
      globalThis.fetch = original
    }
  })

  it('detecta respuestas truncadas por límite de tokens', () => {
    expect(estaTruncado({ ...proveedorPrueba(), formato: 'openai' }, { choices: [{ finish_reason: 'length' }] })).toBe(true)
    expect(estaTruncado({ ...proveedorPrueba(), formato: 'openai' }, { choices: [{ finish_reason: 'stop' }] })).toBe(false)
    expect(estaTruncado({ ...proveedorPrueba(), formato: 'anthropic' }, { stop_reason: 'max_tokens' })).toBe(true)
    expect(estaTruncado({ ...proveedorPrueba(), formato: 'anthropic' }, { stop_reason: 'end_turn' })).toBe(false)
    expect(estaTruncado({ ...proveedorPrueba(), formato: 'openai' }, {})).toBe(false)
  })
})

function proveedorPrueba() {
  return { slot: 'gratis', url: 'https://x', clave: 'k', modelo: 'm', formato: 'openai' as const, timeoutMs: 1000 }
}

// ============================================================
// STREAMING (respuesta en directo) y FOTO ADJUNTA
// ============================================================

describe('leerSSE — parseo de streams de ambos formatos', () => {
  function streamDe(chunks: string[]): ReadableStream<Uint8Array> {
    const enc = new TextEncoder()
    return new ReadableStream({
      start(controller) {
        for (const c of chunks) controller.enqueue(enc.encode(c))
        controller.close()
      },
    })
  }

  it('OpenAI: emite los deltas y detecta finish_reason=length', async () => {
    const tokens: string[] = []
    // Troceado a mitad de línea para ejercitar el buffer
    const r = await leerSSE(streamDe([
      'data: {"choices":[{"del',
      'ta":{"content":"Hola"}}]}\n\ndata: {"choices":[{"delta":{"content":',
      '" mundo"}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n',
    ]), 'openai', t => tokens.push(t))

    expect(tokens.join('')).toBe('Hola mundo')
    expect(r).toEqual({ truncado: true, conTokens: true })
  })

  it('OpenAI: sin finish_reason=length no está truncado', async () => {
    const tokens: string[] = []
    const r = await leerSSE(streamDe([
      'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ]), 'openai', t => tokens.push(t))

    expect(tokens).toEqual(['ok'])
    expect(r).toEqual({ truncado: false, conTokens: true })
  })

  it('Anthropic: lee content_block_delta y message_delta.stop_reason', async () => {
    const tokens: string[] = []
    const r = await leerSSE(streamDe([
      'event: message_start\n',
      'data: {"type":"message_start","message":{}}\n\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"IVA "}}\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"del trimestre"}}\n',
      'data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n\n',
    ]), 'anthropic', t => tokens.push(t))

    expect(tokens.join('')).toBe('IVA del trimestre')
    expect(r.truncado).toBe(true)
    expect(r.conTokens).toBe(true)
  })

  it('ignora líneas raras, eventos ping y respuestas sin tokens', async () => {
    const tokens: string[] = []
    const r = await leerSSE(streamDe([
      ': comentario del servidor\n',
      'event: ping\n',
      'data: {esto no es json\n\n',
      'data: {"type":"ping"}\n\n',
    ]), 'anthropic', t => tokens.push(t))

    expect(tokens).toEqual([])
    expect(r).toEqual({ truncado: false, conTokens: false })
  })

  // #z4: los tokens de uso van al histórico para calcular el coste €
  it('OpenAI: lee usage.completion_tokens del último trozo', async () => {
    const r = await leerSSE(streamDe([
      'data: {"choices":[{"delta":{"content":"hola"}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":120,"completion_tokens":45}}\n\n',
      'data: [DONE]\n\n',
    ]), 'openai', () => undefined)

    expect(r.tokens).toBe(45)
  })

  it('Anthropic: lee usage.output_tokens de message_delta', async () => {
    const r = await leerSSE(streamDe([
      'event: message_start\n',
      'data: {"type":"message_start","message":{}}\n\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
      'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":31}}\n\n',
    ]), 'anthropic', () => undefined)

    expect(r.tokens).toBe(31)
  })

  it('sin usage no hay campo tokens (no se inventa)', async () => {
    const r = await leerSSE(streamDe([
      'data: {"choices":[{"delta":{"content":"sin uso"}}]}\n\n',
      'data: [DONE]\n\n',
    ]), 'openai', () => undefined)

    expect(r.tokens).toBeUndefined()
  })
})

describe('pedirIACorriendo — cadena con streaming', () => {
  it('salta al siguiente proveedor si el primero falla antes de emitir', async () => {
    fijarEntorno({
      IA_CADENA: 'gratis,local',
      IA_GRATIS_URL: 'https://api.groq.com/openai/v1',
      IA_GRATIS_KEY: 'gsk_test',
      IA_GRATIS_MODELO: 'qwen/qwen3.8-27b',
      IA_LOCAL_URL: 'http://localhost:11434/v1',
      IA_LOCAL_MODELO: 'qwen2.5vl:7b',
    })

    const original = globalThis.fetch
    globalThis.fetch = (async (url: unknown) => {
      if (String(url).includes('groq')) {
        return { ok: false, status: 429, json: async () => ({}) } as Response
      }
      const cuerpo = 'data: {"choices":[{"delta":{"content":"hola"}}]}\n\n'
        + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'
        + 'data: [DONE]\n\n'
      return new Response(cuerpo, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    }) as typeof fetch

    try {
      const tokens: string[] = []
      const r = await pedirIACorriendo(
        { mensajes: [{ rol: 'user', contenido: 'hola' }] },
        t => tokens.push(t),
      )
      expect(r).toEqual({ proveedor: 'local', truncado: false })
      expect(tokens.join('')).toBe('hola')
    } finally {
      globalThis.fetch = original
    }
  })

  it('devuelve null si nadie responde (nunca lanza)', async () => {
    fijarEntorno({
      IA_CADENA: 'gratis',
      IA_GRATIS_URL: 'https://x.test/v1',
      IA_GRATIS_KEY: 'k',
      IA_GRATIS_MODELO: 'm',
    })

    const original = globalThis.fetch
    globalThis.fetch = (async () => {
      throw new Error('sin red')
    }) as typeof fetch

    try {
      const tokens: string[] = []
      const r = await pedirIACorriendo(
        { mensajes: [{ rol: 'user', contenido: 'hola' }] },
        t => tokens.push(t),
      )
      expect(r).toBeNull()
      expect(tokens).toEqual([])
    } finally {
      globalThis.fetch = original
    }
  })

  it('#z4 pide usage con stream_options y se repite sin él si el proveedor responde400', async () => {
    fijarEntorno({
      IA_CADENA: 'gratis',
      IA_GRATIS_URL: 'https://api.test/v1',
      IA_GRATIS_KEY: 'k',
      IA_GRATIS_MODELO: 'm',
    })

    const cuerpos: Record<string, unknown>[] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      cuerpos.push(body)
      // El proveedor rechaza stream_options (HTTP400)
      if (cuerpos.length === 1) return { ok: false, status: 400, json: async () => ({}) } as Response
      const sse = 'data: {"choices":[{"delta":{"content":"hola"}}]}\n\n'
        + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"completion_tokens":7}}\n\n'
        + 'data: [DONE]\n\n'
      return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
    }) as typeof fetch

    try {
      const tokens: string[] = []
      const r = await pedirIACorriendo(
        { mensajes: [{ rol: 'user', contenido: 'hola' }] },
        t => tokens.push(t),
      )

      expect(tokens.join('')).toBe('hola')
      expect(r).toEqual({ proveedor: 'gratis', truncado: false })
      expect(cuerpos).toHaveLength(2)
      expect((cuerpos[0]!.stream_options as { include_usage: boolean }).include_usage).toBe(true)
      expect(cuerpos[1]!.stream_options).toBeUndefined() // reintento sin pedir usage
    } finally {
      globalThis.fetch = original
    }
  })
})

describe('validarImagenChat del chat — jpeg/png/webp/gif y5 MB', () => {
  it('acepta data URLs válidas', () => {
    expect(validarImagenChat('data:image/png;base64,aGVsbG8='))
      .toEqual({ mime: 'image/png', base64: 'aGVsbG8=' })
    expect(validarImagenChat('data:image/jpeg;base64,/9j/4AAQ')).toEqual({ mime: 'image/jpeg', base64: '/9j/4AAQ' })
  })

  it('rechaza formatos distintos de los admitidos', () => {
    expect(validarImagenChat('data:image/bmp;base64,aGVsbG8=')).toBeNull()
    expect(validarImagenChat('data:image/svg+xml;base64,aGVsbG8=')).toBeNull()
    expect(validarImagenChat('https://ejemplo.com/foto.png')).toBeNull()
    expect(validarImagenChat('hola')).toBeNull()
  })

  it('rechaza imágenes por encima de5 MB y base64 corrupto', () => {
    const gigante = `data:image/png;base64,${'A'.repeat(5 * 1024 * 1024 * (4 / 3) + 10)}`
    expect(validarImagenChat(gigante)).toBeNull()
    expect(validarImagenChat('data:image/png;base64,esto no es base64!!')).toBeNull()
  })
})

// ============================================================
// HERRAMIENTAS (function calling): consulta de datos + acciones
// ============================================================

describe('herramientas del asistente', () => {
  it('solo las de escritura exigen confirmación', () => {
    expect(esEscritura('crear_recordatorio')).toBe(true)
    expect(esEscritura('marcar_factura_pagada')).toBe(true)
    expect(esEscritura('crear_factura')).toBe(true)
    expect(esEscritura('conciliar_movimiento')).toBe(true)
    expect(esEscritura('enviar_factura_email')).toBe(true)
    expect(esEscritura('generar_modelo')).toBe(true)
    expect(esEscritura('crear_pago_recurrente')).toBe(true)
    expect(esEscritura('consultar_facturas')).toBe(false)
    expect(esEscritura('consultar_nominas')).toBe(false)
    expect(esEscritura('consultar_movimientos_banco')).toBe(false)
    expect(esEscritura('consultar_cuenta')).toBe(false)
    expect(esEscritura('consultar_resumen_mes')).toBe(false)
    expect(esEscritura('consultar_documentos')).toBe(false)
    expect(esEscritura('leer_documento')).toBe(false)
    expect(esEscritura('exportar_facturas')).toBe(false)
    expect(esEscritura('consultar_duplicados')).toBe(false)
    expect(esEscritura('gestionar_preferencia')).toBe(true)
    expect(esEscritura('no-existe')).toBe(false)
    // Catálogo:17 herramientas con JSON Schema tipado (9 de lectura,8 de escritura)
    expect(HERRAMIENTAS).toHaveLength(17)
    expect(HERRAMIENTAS.filter(h => h.escritura)).toHaveLength(8)
    for (const h of HERRAMIENTAS) expect(h.parametros.type).toBe('object')
  })

  it('valida y normaliza argumentos de consulta', () => {
    expect(validarArgumentos('consultar_facturas', { tipo: 'gasto', anio: 2026, limite: 999 }))
      .toEqual({ ok: true, args: { tipo: 'gasto', anio: 2026, limite: 50 } })
    expect(validarArgumentos('consultar_facturas', { tipo: 'pirata' }).ok).toBe(false)
    expect(validarArgumentos('consultar_facturas', { desde: 'ayer' }).ok).toBe(false)
    expect(validarArgumentos('consultar_facturas', { anio: 1800 }).ok).toBe(false)
    expect(validarArgumentos('consultar_movimientos_banco', { categoria: 'otra' }).ok).toBe(false)
    expect(validarArgumentos('consultar_cuenta', {})).toEqual({ ok: true, args: {} })
    expect(validarArgumentos('herramienta-fantasma', {}).ok).toBe(false)
  })

  it('valida las herramientas de documentos (solo lectura)', () => {
    expect(validarArgumentos('consultar_resumen_mes', { anio: 2026, mes: 12 }))
      .toEqual({ ok: true, args: { anio: 2026, mes: 12 } })
    expect(validarArgumentos('consultar_resumen_mes', {})).toEqual({ ok: true, args: { anio: new Date().getFullYear(), mes: new Date().getMonth() + 1 } })
    expect(validarArgumentos('consultar_resumen_mes', { mes: 13 }).ok).toBe(true) // se recorta a12
    const mesRecortado = validarArgumentos('consultar_resumen_mes', { mes: 13 })
    if (mesRecortado.ok) expect(mesRecortado.args.mes).toBe(12)

    expect(validarArgumentos('consultar_documentos', { tipo: 'nomina', limite: 5 }))
      .toEqual({ ok: true, args: { tipo: 'nomina', limite: 5 } })
    expect(validarArgumentos('consultar_documentos', {})).toEqual({ ok: true, args: { limite: 10 } })
    expect(validarArgumentos('consultar_documentos', { limite: 999 }).ok).toBe(true) // se recorta a50
    const recortado = validarArgumentos('consultar_documentos', { limite: 999 })
    if (recortado.ok) expect(recortado.args.limite).toBe(50)

    expect(validarArgumentos('leer_documento', { documentoId: 'doc123' }))
      .toEqual({ ok: true, args: { documentoId: 'doc123' } })
    expect(validarArgumentos('leer_documento', {}).ok).toBe(false)

    // exportar_facturas: filtros opcionales validados
    expect(validarArgumentos('exportar_facturas', { desde: '2026-01-01', hasta: '2026-12-31', tipo: 'gasto', limite: 100 }))
      .toEqual({ ok: true, args: { desde: '2026-01-01', hasta: '2026-12-31', tipo: 'gasto', limite: 100 } })
    expect(validarArgumentos('exportar_facturas', {})).toEqual({ ok: true, args: { limite: 500 } })
    expect(validarArgumentos('exportar_facturas', { desde: 'ayer' }).ok).toBe(false)
    expect(validarArgumentos('exportar_facturas', { tipo: 'proforma' }).ok).toBe(false)
    const limitado = validarArgumentos('exportar_facturas', { limite: 9999 })
    if (limitado.ok) expect(limitado.args.limite).toBe(1000)

    // gestionar_preferencia (#t): guardar o borrar, texto mínimo3
    expect(validarArgumentos('gestionar_preferencia', { accion: 'guardar', texto: 'Usa siempre euros' }))
      .toEqual({ ok: true, args: { accion: 'guardar', texto: 'Usa siempre euros' } })
    expect(validarArgumentos('gestionar_preferencia', { accion: 'borrar', texto: 'euros' }).ok).toBe(true)
    expect(validarArgumentos('gestionar_preferencia', { accion: 'olvidar', texto: 'euros' }).ok).toBe(false)
    expect(validarArgumentos('gestionar_preferencia', { accion: 'guardar', texto: 'ab' }).ok).toBe(false)

    expect(descripcionAccion('gestionar_preferencia', { accion: 'guardar', texto: 'Usa siempre euros' }))
      .toBe('Guardar la preferencia «Usa siempre euros»')
    expect(descripcionAccion('gestionar_preferencia', { accion: 'borrar', texto: 'euros' }, 'en'))
      .toBe('Delete the preference “euros”')
  })

  it('valida las acciones de escritura (las que cambian datos)', () => {
    expect(validarArgumentos('crear_recordatorio', { fecha: '2026-07-15', titulo: 'Pagar IVA' }))
      .toEqual({ ok: true, args: { fecha: '2026-07-15', titulo: 'Pagar IVA' } })
    expect(validarArgumentos('crear_recordatorio', { titulo: 'Sin fecha' }).ok).toBe(false)
    expect(validarArgumentos('crear_recordatorio', { fecha: '2026-07-15' }).ok).toBe(false)
    expect(validarArgumentos('marcar_factura_pagada', { numero: '2026/15', buscar: 'ACME' }))
      .toEqual({ ok: true, args: { numero: '2026/15', buscar: 'ACME' } })
    expect(validarArgumentos('marcar_factura_pagada', {}).ok).toBe(false)
  })

  it('valida las nuevas acciones: crear factura, conciliar y enviar email', () => {
    // crear_factura: todo correcto → args normalizados
    const base = {
      tipo: 'gasto',
      emisorReceptor: 'ACME SL',
      fechaEmision: '2026-12-01',
      baseImponible: 100,
      iva: 21,
      estado: 'pagada',
    }
    expect(validarArgumentos('crear_factura', base)).toEqual({
      ok: true,
      args: { tipo: 'gasto', emisorReceptor: 'ACME SL', fechaEmision: '2026-12-01', baseImponible: 100, iva: 21, estado: 'pagada' },
    })

    expect(validarArgumentos('crear_factura', { ...base, tipo: 'inventado' }).ok).toBe(false)
    expect(validarArgumentos('crear_factura', { ...base, fechaEmision: 'ayer' }).ok).toBe(false)
    expect(validarArgumentos('crear_factura', { ...base, baseImponible: -5 }).ok).toBe(false)
    expect(validarArgumentos('crear_factura', { ...base, iva: 300 }).ok).toBe(false)
    expect(validarArgumentos('crear_factura', { ...base, emisorReceptor: '' }).ok).toBe(false)
    // total opcional pero validado
    expect(validarArgumentos('crear_factura', { ...base, total: 121 }).ok).toBe(true)
    expect(validarArgumentos('crear_factura', { ...base, total: -1 }).ok).toBe(false)

    // conciliar_movimiento: ambos ids obligatorios
    expect(validarArgumentos('conciliar_movimiento', { movimientoId: 'm1', facturaId: 'f1' }))
      .toEqual({ ok: true, args: { movimientoId: 'm1', facturaId: 'f1' } })
    expect(validarArgumentos('conciliar_movimiento', { movimientoId: 'm1' }).ok).toBe(false)

    // enviar_factura_email: email real
    expect(validarArgumentos('enviar_factura_email', { facturaId: 'f1', email: 'cliente@acme.es' }))
      .toEqual({ ok: true, args: { facturaId: 'f1', email: 'cliente@acme.es' } })
    expect(validarArgumentos('enviar_factura_email', { facturaId: 'f1', email: 'no-es-email' }).ok).toBe(false)
    expect(validarArgumentos('enviar_factura_email', { email: 'cliente@acme.es' }).ok).toBe(false)
  })

  it('valida generar_modelo y crear_pago_recurrente', () => {
    expect(validarArgumentos('generar_modelo', { anyo: 2026, trimestre: 2 }))
      .toEqual({ ok: true, args: { anyo: 2026, trimestre: 2 } })
    expect(validarArgumentos('generar_modelo', { anyo: 1999, trimestre: 2 }).ok).toBe(false)
    expect(validarArgumentos('generar_modelo', { anyo: 2026, trimestre: 5 }).ok).toBe(false)
    expect(validarArgumentos('generar_modelo', { trimestre: 2 }).ok).toBe(false)

    const pago = { tipo: 'gasto', emisorReceptor: 'Iberdrola', baseImponible: 45.5, iva: 21, diaGeneracion: 5 }
    expect(validarArgumentos('crear_pago_recurrente', pago)).toEqual({ ok: true, args: pago })
    expect(validarArgumentos('crear_pago_recurrente', { ...pago, iva: 15 }).ok).toBe(false)
    expect(validarArgumentos('crear_pago_recurrente', { ...pago, diaGeneracion: 31 }).ok).toBe(false)
    expect(validarArgumentos('crear_pago_recurrente', { ...pago, tipo: 'otra' }).ok).toBe(false)
    expect(validarArgumentos('crear_pago_recurrente', { ...pago, baseImponible: -1 }).ok).toBe(false)
  })

  it('describe generar_modelo y el pago recurrente en el idioma de la interfaz', () => {
    expect(descripcionAccion('generar_modelo', { anyo: 2026, trimestre: 2 }))
      .toBe('Generar los modelos fiscales del T2 de 2026')
    expect(descripcionAccion('generar_modelo', { anyo: 2026, trimestre: 4 }, 'en'))
      .toBe('Generate the tax forms for Q4 2026')
    const d = descripcionAccion('crear_pago_recurrente', { tipo: 'gasto', emisorReceptor: 'Iberdrola', baseImponible: 45.5, diaGeneracion: 5 })
    expect(d).toMatch(/^Programar pago recurrente \(gasto\) de [\d.,]+ € a Iberdrola el día 5$/)
    expect(descripcionAccion('crear_pago_recurrente', { tipo: 'ingreso', emisorReceptor: 'ACME', baseImponible: 100, diaGeneracion: 1 }, 'en'))
      .toBe('Schedule a recurring income of 100 € to ACME on day 1')
  })

  it('describe las nuevas acciones en el idioma de la interfaz', () => {
    // El formato numérico depende del ICU del entorno: se comprueba la forma
    const crear = descripcionAccion('crear_factura', { tipo: 'gasto', emisorReceptor: 'ACME SL', baseImponible: 1234.5 })
    expect(crear).toMatch(/^Crear factura de gasto de [\d.,]+ € a ACME SL$/)
    expect(descripcionAccion('crear_factura', { tipo: 'ingreso', emisorReceptor: 'ACME', total: 100 }, 'en'))
      .toBe('Create an invoice (income) for 100 € to ACME')
    expect(descripcionAccion('conciliar_movimiento', { movimientoId: 'abcdef1234', facturaId: 'zz99887766' }))
      .toBe('Vincular un movimiento bancario con una factura (abcdef12 → zz998877)')
    expect(descripcionAccion('enviar_factura_email', { facturaId: 'f-2026-001', email: 'a@b.es' }, 'gl'))
      .toBe('Enviar a factura f-2026-0 por email a a@b.es') // el id se recorta a8
  })

  describe('descripcionAccion — lo que ve el usuario en el diálogo', () => {
    it('en español', () => {
      expect(descripcionAccion('crear_recordatorio', { fecha: '2026-07-15', titulo: 'Pagar IVA' }))
        .toBe('Crear el recordatorio «Pagar IVA» para el 15/07/2026')
      expect(descripcionAccion('marcar_factura_pagada', { numero: '2026/15', buscar: 'ACME' }))
        .toBe('Marcar la factura 2026/15 (ACME) como pagada')
      expect(descripcionAccion('marcar_factura_pagada', { numero: '2026/15' }))
        .toBe('Marcar la factura 2026/15 como pagada')
    })
    it('en el idioma de la interfaz', () => {
      expect(descripcionAccion('marcar_factura_pagada', { numero: '2026/15' }, 'en'))
        .toBe('Mark invoice 2026/15 as paid')
      expect(descripcionAccion('crear_recordatorio', { fecha: '2026-07-15', titulo: 'IVA' }, 'ca'))
        .toBe('Crear el recordatori «IVA» per al 15/07/2026')
      expect(descripcionAccion('crear_recordatorio', { fecha: '2026-07-15', titulo: 'IVA' }, 'eu'))
        .toBe('Sortu «IVA» oharra 15/07/2026 egunean')
    })
  })

  it('leerSSE acumula las tool_calls troceadas por el proveedor', async () => {
    const enc = new TextEncoder()
    const linea = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`
    const flujo = new ReadableStream<Uint8Array>({
      start(controller) {
        // OpenAI envía el id y el nombre en el primer trozo y los argumentos partidos
        controller.enqueue(enc.encode(linea({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'consultar_facturas', arguments: '' } }] } }] })))
        controller.enqueue(enc.encode(linea({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"anio":' } }] } }] })))
        controller.enqueue(enc.encode(linea({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '2026}' } }] } }] })))
        controller.enqueue(enc.encode('data: [DONE]\n\n'))
        controller.close()
      },
    })

    const tokens: string[] = []
    const r = await leerSSE(flujo, 'openai', t => tokens.push(t))

    expect(tokens).toEqual([])
    expect(r.conTokens).toBe(false)
    expect(r.toolCalls).toEqual([
      { id: 'call_1', nombre: 'consultar_facturas', argumentos: '{"anio":2026}' },
    ])
    expect(JSON.parse(r.toolCalls![0]!.argumentos)).toEqual({ anio: 2026 })
  })

  it('si el proveedor rechaza las herramientas, se le repite sin ellas', async () => {
    fijarEntorno({
      IA_CADENA: 'gratis',
      IA_GRATIS_URL: 'https://x.test/v1',
      IA_GRATIS_KEY: 'k',
      IA_GRATIS_MODELO: 'm',
    })

    const cuerpos: string[] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const cuerpo = String(init?.body ?? '')
      cuerpos.push(cuerpo)
      if (cuerpo.includes('"tools"')) {
        // Muchos proveedores gratis rechazan el parámetro tools
        return { ok: false, status: 400, json: async () => ({}) } as Response
      }
      return new Response(
        'data: {"choices":[{"delta":{"content":"sin tools"}}]}\n\n'
        + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'
        + 'data: [DONE]\n\n',
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )
    }) as typeof fetch

    try {
      const tokens: string[] = []
      const r = await pedirIACorriendo(
        { mensajes: [{ rol: 'user', contenido: 'hola' }], herramientas: HERRAMIENTAS },
        t => tokens.push(t),
      )
      expect(cuerpos).toHaveLength(2)
      expect(cuerpos[0]).toContain('"tools"')
      expect(cuerpos[1]).not.toContain('"tools"')
      expect(r).toEqual({ proveedor: 'gratis', truncado: false })
      expect(tokens.join('')).toBe('sin tools')
    } finally {
      globalThis.fetch = original
    }
  })
})
