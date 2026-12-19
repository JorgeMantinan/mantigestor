import { describe, it, expect } from 'vitest'
import {
  totalesBanco,
  movimientosComoConceptos,
  mesDeFecha,
  anioDeFecha,
  type MovimientoBancoDashboard,
} from '@/lib/dashboard-movimientos'

// 2022:296 movimientos reales importados (abonos y cargos, ninguno conciliado)
const abonos: MovimientoBancoDashboard[] = [
  { fecha: '2022-01-01T00:00:00+00:00', importe: 40000, conciliado: false },  // +400,00
  { fecha: '2022-03-14T00:00:00+00:00', importe: 500, conciliado: false },    // +5,00
]
const cargos: MovimientoBancoDashboard[] = [
  { fecha: '2022-01-03T00:00:00+00:00', importe: -4150, conciliado: false },  // -41,50
  { fecha: '2022-12-30T00:00:00+00:00', importe: -29395, conciliado: false }, // -293,95
]

describe('totalesBanco', () => {
  it('suma abonos y cargos en céntimos', () => {
    const t = totalesBanco([...abonos, ...cargos])
    expect(t.abonos).toBe(40500)
    expect(t.cargos).toBe(33545)
    expect(t.neto).toBe(6955)
    expect(t.cantidadAbonos).toBe(2)
    expect(t.cantidadCargos).toBe(2)
    expect(t.cantidad).toBe(4)
  })

  it('excluye los movimientos conciliados (ya cuentan como factura)', () => {
    const conciliado: MovimientoBancoDashboard = {
      fecha: '2022-02-01T00:00:00+00:00',
      importe: 100000, // +1.000,00 conciliado con una factura
      conciliado: true,
    }
    const t = totalesBanco([...abonos, conciliado])
    expect(t.abonos).toBe(40500) // no se duplica
    expect(t.cantidad).toBe(2)
  })

  it('devuelve cero con lista vacía', () => {
    const t = totalesBanco([])
    expect(t.abonos).toBe(0)
    expect(t.cargos).toBe(0)
    expect(t.neto).toBe(0)
    expect(t.cantidad).toBe(0)
  })

  it('excluye las transferencias entre cuentas propias (no son ingreso ni gasto)', () => {
    const trasvase: MovimientoBancoDashboard[] = [
      { fecha: '2022-05-01T00:00:00+00:00', importe: -100000, conciliado: false, categoria: 'transferencia' }, // saco1.000 € de una cuenta
      { fecha: '2022-05-01T00:00:00+00:00', importe: 100000, conciliado: false, categoria: 'transferencia' },  // entran a la otra
    ]
    const t = totalesBanco([...abonos, ...cargos, ...trasvase])
    expect(t.abonos).toBe(40500)   // el abono de1.000 € no cuenta
    expect(t.cargos).toBe(33545)   // ni el cargo
    expect(t.cantidad).toBe(4)
    expect(t.neto).toBe(6955)
  })
})

describe('movimientosComoConceptos', () => {
  it('convierte a ingresos/gastos con importe absoluto y fecha ISO', () => {
    const c = movimientosComoConceptos([...abonos, ...cargos])
    expect(c).toHaveLength(4)
    expect(c[0]).toEqual({ tipo: 'ingreso', total: 40000, fechaEmision: '2022-01-01' })
    expect(c[2]).toEqual({ tipo: 'gasto', total: 4150, fechaEmision: '2022-01-03' })
  })

  it('usa la parte de fecha (sin desfase de zona horaria)', () => {
    // Medianoche UTC =23:00 del día anterior en España: el mes debe seguir siendo enero
    const c = movimientosComoConceptos([abonos[0]!])
    expect(c[0]!.fechaEmision).toBe('2022-01-01')
    expect(new Date(c[0]!.fechaEmision).getMonth()).toBe(0)
  })

  it('no incluye conciliados (evita doble cómputo con facturas)', () => {
    const conciliado: MovimientoBancoDashboard = {
      fecha: '2022-02-01T00:00:00+00:00',
      importe: 100000,
      conciliado: true,
    }
    expect(movimientosComoConceptos([...abonos, conciliado])).toHaveLength(2)
  })

  it('no incluye transferencias entre cuentas propias', () => {
    const trasvase: MovimientoBancoDashboard = {
      fecha: '2022-05-01T00:00:00+00:00',
      importe: -100000,
      conciliado: false,
      categoria: 'transferencia',
    }
    expect(movimientosComoConceptos([...abonos, ...cargos, trasvase])).toHaveLength(4)
  })
})

describe('mesDeFecha / anioDeFecha', () => {
  it('lee el mes y el año del string ISO sin desfases', () => {
    expect(mesDeFecha('2022-01-01T00:00:00+00:00')).toBe(1)
    expect(mesDeFecha('2022-01-01T00:00:00.000Z')).toBe(1)
    expect(mesDeFecha('2022-12-30')).toBe(12)
    expect(anioDeFecha('2022-12-30T00:00:00+00:00')).toBe(2022)
  })

  it('devuelve 0 con basura (pie de página, cadena vacía)', () => {
    expect(mesDeFecha('Le informamos de que el R.D. 2.606/1996...')).toBe(0)
    expect(mesDeFecha('')).toBe(0)
    expect(anioDeFecha('texto')).toBe(0)
  })
})
