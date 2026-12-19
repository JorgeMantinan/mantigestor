import { describe, it, expect, afterEach } from 'vitest'
import { umbralIVA, netoIVATrimestre, contenidoAvisoIVA, hayQueAvisarIVA, type FacturaIVA } from '@/lib/iva-umbral'

afterEach(() => {
  delete process.env.IVA_AVISO_EUR
})

const factura = (tipo: string, base: number, iva: number, fecha: string): FacturaIVA => ({
  tipo,
  baseImponible: base,
  iva,
  fechaEmision: fecha,
})

describe('umbralIVA (#d)', () => {
  it('por defecto avisa a partir de500 €', () => {
    delete process.env.IVA_AVISO_EUR
    expect(umbralIVA()).toBe(500)
  })

  it('se puede configurar con IVA_AVISO_EUR', () => {
    process.env.IVA_AVISO_EUR = '1200'
    expect(umbralIVA()).toBe(1200)
    process.env.IVA_AVISO_EUR = 'basura'
    expect(umbralIVA()).toBe(500)
    process.env.IVA_AVISO_EUR = '-10'
    expect(umbralIVA()).toBe(500)
    process.env.IVA_AVISO_EUR = '799.9'
    expect(umbralIVA()).toBe(799)
  })
})

describe('netoIVATrimestre', () => {
  const ahora = new Date('2026-05-10T12:00:00Z') // Q2 2026

  it('calcula el IVA neto del trimestre en curso (ingresos − gastos)', () => {
    const r = netoIVATrimestre([
      factura('ingreso', 100_000, 21, '2026-04-15'), //1.000 € →210 € recaudados
      factura('gasto', 50_000, 21, '2026-05-01'),    //  500 € →105 € soportados
    ], ahora)

    expect(r.etiqueta).toBe('T2 2026')
    expect(r.ingresar).toBe(210)
    expect(r.soportado).toBe(105)
    expect(r.neto).toBe(105)
  })

  it('solo cuenta las facturas del trimestre (no el anterior ni el siguiente)', () => {
    const r = netoIVATrimestre([
      factura('ingreso', 100_000, 21, '2026-03-31'), // T1 → fuera
      factura('ingreso', 100_000, 21, '2026-04-01'), // primer día del T2 → dentro
      factura('ingreso', 100_000, 21, '2026-06-30'), // último día del T2 → dentro
      factura('ingreso', 100_000, 21, '2026-07-01'), // T3 → fuera
      factura('ingreso', 100_000, 21, 'no-es-fecha'), // basura → fuera
    ], ahora)

    expect(r.ingresar).toBe(420) //2 ×210 € (abr1 y jun30)
    expect(r.etiqueta).toBe('T2 2026')
  })

  it('en enero empieza el T1 y en diciembre el T4', () => {
    expect(netoIVATrimestre([], new Date('2026-01-05T00:00:00Z')).etiqueta).toBe('T1 2026')
    expect(netoIVATrimestre([], new Date('2026-12-31T23:00:00Z')).etiqueta).toBe('T4 2026')
    expect(netoIVATrimestre([], new Date('2026-12-31T23:00:00Z')).neto).toBe(0)
  })

  it('ignora tipos que no son factura (proformas, etc.)', () => {
    const r = netoIVATrimestre([factura('proforma', 100_000, 21, '2026-04-10')], ahora)
    expect(r.neto).toBe(0)
  })
})

describe('aviso de IVA', () => {
  const resumen = netoIVATrimestre([factura('ingreso', 1_000_000, 21, '2026-04-10')], new Date('2026-05-10T12:00:00Z'))

  it('avisa solo al superar el umbral (inclusive)', () => {
    expect(resumen.neto).toBe(2100)
    expect(hayQueAvisarIVA(resumen, 2100)).toBe(true)
    expect(hayQueAvisarIVA(resumen, 2101)).toBe(false)
    expect(hayQueAvisarIVA(resumen, 500)).toBe(true)
  })

  it('el texto explica la cifra, el umbral y la etiqueta del trimestre', () => {
    const texto = contenidoAvisoIVA(resumen, 500)
    expect(texto).toContain('T2 2026')
    // El formato numérico depende del ICU del entorno: se comprueba el valor
    expect(texto).toContain(String(resumen.neto))
    expect(texto).toContain('500')
    expect(texto).toContain('aparta ese dinero')
  })
})
