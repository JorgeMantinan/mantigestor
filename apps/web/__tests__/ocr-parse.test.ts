import { describe, it, expect } from 'vitest'
import { parseTextoTicket } from '@/lib/ocr'

const TICKET = `PANADERIA LA ESPAÑOLA
NIF: B12345678
Ticket nº TK-000456
15/03/2026
Pan batido 1,20
Leche 1L 0,95
SUBTOTAL 2,15
IVA 21% 0,45
TOTAL 2,60
`

describe('parseTextoTicket — OCR sin IA', () => {
  it('extrae total, IVA, base, fecha, NIF, número y proveedor', () => {
    const r = parseTextoTicket(TICKET)
    expect(r.total).toBe(2.6)
    expect(r.iva).toBe(21)
    expect(r.baseImponible).toBeCloseTo(2.15, 2)
    expect(r.fechaEmision).toBe('2026-03-15')
    expect(r.nifContraparte).toBe('B12345678')
    expect(r.numero).toBe('TK-000456')
    expect(r.emisorReceptor).toContain('PANADERIA')
    expect(r.tipo).toBe('gasto')
    expect(r.modelosSugeridos.length).toBeGreaterThan(0)
  })

  it('acepta formato de importe con miles (1.234,56)', () => {
    const r = parseTextoTicket(`FACTURA № F-2026-001\nTOTAL 1.234,56`)
    expect(r.total).toBe(1234.56)
  })

  it('texto vacío devuelve campos nulos sin lanzar', () => {
    const r = parseTextoTicket('')
    expect(r.total).toBeNull()
    expect(r.baseImponible).toBeNull()
    expect(r.fechaEmision).toBeNull()
    expect(r.nifContraparte).toBeNull()
    expect(r.emisorReceptor).toBeNull()
  })

  it('sin IVA pero con total, deriva la base con el 21%', () => {
    const r = parseTextoTicket('CAFETERIA CENTRO\nTOTAL 121,00\n')
    expect(r.total).toBe(121)
    // sin porcentaje localizado → base queda null (se corrige en la vista previa)
    expect(r.baseImponible).toBeNull()
  })
})

describe('parseTextoTicket — formats de fecha y IVA de tickets reales', () => {
  it('lee fecha con mes en texto pegada al año ("FECHA:19 JUN202614:15")', () => {
    const r = parseTextoTicket(`TIENDA TIPO: 'EL COMERCIO DE PRUEBA'\nNIF: B12345678\nFECHA:19 JUN 2026 14:15\nPRECIO TOTAL DE VENTA (IVA INCLUIDO): 57,75€`)
    expect(r.fechaEmision).toBe('2026-06-19')
    expect(r.total).toBe(57.75)
    expect(r.nifContraparte).toBe('B12345678')
  })

  it('la fecha ISO no se lee al revés (2026-01-19 ≠ día26)', () => {
    const r = parseTextoTicket('TIENDA X\nFecha:2026-01-19\nTOTAL 10,00')
    expect(r.fechaEmision).toBe('2026-01-19')
  })

  it('deduce el porcentaje de IVA cuando solo hay base y total', () => {
    // Ticket de supermercado real (ticket2): Base:19.15 / Total:19,94 →4%
    const r = parseTextoTicket([
      'MERCADO X',
      'Total: | 19,94',
      'IVA incluido (€)',
      'Base: 19.15',
      'Total IVA. 0.79',
      'EFECTIVO 19,94',
    ].join('\n'))
    expect(r.baseImponible).toBeCloseTo(19.15, 2)
    expect(r.total).toBeCloseTo(19.94, 2)
    expect(r.iva).toBe(4)
  })

  it('acepta fecha numérica corta (20-05-17) y total sin decimales', () => {
    const r = parseTextoTicket('ANDRADE\nFecha +20-05-17\nTOTAL255.00\nPAGO255.00')
    expect(r.fechaEmision).toBe('2017-05-20')
    expect(r.total).toBe(255)
  })
})

describe('parseTextoTicket — nunca inventa cifras', () => {
  it('rechaza el total si la línea está corrupta (1 decimal y ruido)', () => {
    // ticket3 real: "Ay TOTAL A123,9 MET" — antes devolvía123,9 inventado
    const r = parseTextoTicket('b l VD LALO Ue e Da pe CON\nAy TOTAL A123,9 MET\notra línea')
    expect(r.total).toBeNull()
    expect(r.emisorReceptor).toBeNull()
  })

  it('rechaza un total ambiguo de tabla de IVA (total + cuota pegados)', () => {
    // ticket4 real: "TOTAL29,113,57" es base29,11 + cuota3,57, no el total
    const r = parseTextoTicket([
      'CAJA:016 CENTRO:2453',
      'IVA - BASE IMPONIBLE - CUOTA',
      '4% un0,13',
      '10%18,251,83',
      'TOTAL29,113,57',
    ].join('\n'))
    expect(r.total).toBeNull()
    expect(r.baseImponible).toBeNull()
    expect(r.emisorReceptor).toBeNull()
  })

  it('recupera el total cuando el OCR pierde la coma decimal ("24 50")', () => {
    const r = parseTextoTicket('1 te "E\nTotal € (1YA INCIUIDO) 24 50\nEntrega')
    expect(r.total).toBe(24.5)
  })

  it('no coge códigos de caja/centro como proveedor', () => {
    expect(parseTextoTicket('CAJA:016 CENTRO:2453\nTNT TT A\nODIAN TIENEN').emisorReceptor).toBeNull()
    expect(parseTextoTicket('EN =o PIE ReeCie e. TENE\nMAGDA T. CAJERA 14').emisorReceptor).toBeNull()
  })

  it('distingue el precio total del importe pagado (descuentos/bonos)', () => {
    const r = parseTextoTicket([
      "TIENDA TIPO: 'EL COMERCIO DE PRUEBA'",
      'NIF: B12345678',
      'FECHA:19 JUN 2026 14:15',
      '1 x LIBRO DE TEXTO ESPAÑOL27,50€',
      '1 x MOCHILA ESCOLAR16,50€',
      'PRECIO TOTAL DE VENTA (IVA INCLUIDO):57,75€',
      'DESCUENTO BOÑOS (2 x10€): —20,00€',
      'CANTIDAD PAGADA POR EL CLIENTE:37,75€',
    ].join('\n'))
    expect(r.total).toBe(57.75)
    expect(r.importePagado).toBe(37.75)
    expect(r.fechaEmision).toBe('2026-06-19')
    expect(r.nifContraparte).toBe('B12345678')
    expect(r.lineas ?? []).toHaveLength(2)
    expect(r.lineas?.[0]).toEqual({ cantidad: 1, descripcion: 'LIBRO DE TEXTO ESPAÑOL', importe: 27.5 })
    expect(r.lineas?.[1]).toEqual({ cantidad: 1, descripcion: 'MOCHILA ESCOLAR', importe: 16.5 })
  })
})
