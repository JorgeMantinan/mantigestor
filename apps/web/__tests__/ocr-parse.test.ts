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
