import { describe, it, expect } from 'vitest'
import { cuandoVence, etiquetaVencimiento } from '@/lib/vencimientos'

describe('cuandoVence', () => {
  it('cubre vencida, hoy, mañana y futuro', () => {
    expect(cuandoVence(-3)).toBe('VENCIDA hace3 días')
    expect(cuandoVence(-1)).toBe('VENCIDA hace1 días')
    expect(cuandoVence(0)).toBe('vence HOY')
    expect(cuandoVence(1)).toBe('vence MAÑANA')
    expect(cuandoVence(5)).toBe('vence en5 días')
  })
})

describe('etiquetaVencimiento (#q)', () => {
  const base = {
    tipo: 'ingreso',
    numero: '2026/15',
    emisorReceptor: 'ACME SL',
    total: 12_100,
    fechaVencimiento: '2026-12-19T00:00:00.000Z',
    diffDias: 0,
  }

  it('describe la factura completa con su estado (texto legible, no uuid)', () => {
    const txt = etiquetaVencimiento(base)
    expect(txt).toContain('Factura 2026/15')
    expect(txt).toContain('ACME SL')
    expect(txt).toContain('vence HOY')
    expect(txt).not.toMatch(/^[0-9a-f-]{36}$/) // nunca un identificador
  })

  it('distingue los GASTOS (lo que debes pagar) de los cobros', () => {
    expect(etiquetaVencimiento({ ...base, tipo: 'gasto' })).toContain('Gasto 2026/15')
    expect(etiquetaVencimiento({ ...base, tipo: 'ingreso' })).toContain('Factura 2026/15')
  })

  it('marca las vencidas', () => {
    expect(etiquetaVencimiento({ ...base, diffDias: -4 })).toContain('VENCIDA hace4 días')
  })
})
