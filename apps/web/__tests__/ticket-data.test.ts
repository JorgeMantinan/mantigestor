import { describe, it, expect, afterEach } from 'vitest'
import { montarDatosTicket } from '@/lib/ticket-data'
import { parsearRespuestaIA, esLecturaPocoFiable, hayIADisponible } from '@/lib/ocr'

const CLAVES_IA = ['ANTHROPIC_API_KEY', 'OCR_IA_BASE_URL', 'OCR_IA_API_KEY', 'OPENAI_API_KEY']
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

describe('hayIADisponible — proveedor configurable (Anthropic u OpenAI-compatible)', () => {
  it('sin nada configurado no hay IA', () => {
    fijarEntorno({})
    expect(hayIADisponible()).toBe(false)
  })

  it('Anthropic por defecto con ANTHROPIC_API_KEY', () => {
    fijarEntorno({ ANTHROPIC_API_KEY: 'sk-ant-test' })
    expect(hayIADisponible()).toBe(true)
  })

  it('cualquier compatible OpenAI con base URL + key (Groq, Mistral, Ollama…)', () => {
    fijarEntorno({ OCR_IA_BASE_URL: 'https://api.groq.com/openai/v1', OCR_IA_API_KEY: 'gsk_test' })
    expect(hayIADisponible()).toBe(true)
  })

  it('base URL sin key → no disponible', () => {
    fijarEntorno({ OCR_IA_BASE_URL: 'http://localhost:11434/v1' })
    expect(hayIADisponible()).toBe(false)
  })
})
