import { describe, it, expect, afterEach } from 'vitest'
import {
  limiteMensualIA,
  usoMensualIA,
  alcanzaLimiteIA,
  mensajeLimiteIA,
  inicioDelMes,
} from '@/lib/ia-presupuesto'

afterEach(() => {
  delete process.env.IA_LIMITE_MES
})

describe('presupuesto mensual de IA (#20)', () => {
  it('sin IA_LIMITE_MES no hay límite (no se corta a nadie)', () => {
    delete process.env.IA_LIMITE_MES
    expect(limiteMensualIA()).toBe(0)
    expect(alcanzaLimiteIA(10_000)).toBe(false)
    expect(usoMensualIA(999)).toEqual({ usados: 999, limite: 0, restantes: null })
  })

  it('con límite configurado, corta al llegar a él', () => {
    process.env.IA_LIMITE_MES = '100'
    expect(limiteMensualIA()).toBe(100)
    expect(alcanzaLimiteIA(99)).toBe(false)
    expect(alcanzaLimiteIA(100)).toBe(true)
    expect(alcanzaLimiteIA(150)).toBe(true)
    expect(usoMensualIA(40)).toEqual({ usados: 40, limite: 100, restantes: 60 })
    expect(usoMensualIA(120).restantes).toBe(0) // nunca negativo
  })

  it('valores basura del env se ignoran', () => {
    process.env.IA_LIMITE_MES = 'no-numero'
    expect(limiteMensualIA()).toBe(0)
    process.env.IA_LIMITE_MES = '-5'
    expect(limiteMensualIA()).toBe(0)
    process.env.IA_LIMITE_MES = '25.7'
    expect(limiteMensualIA()).toBe(25)
  })

  it('el mensaje de corte explica el límite y el restablecimiento', () => {
    process.env.IA_LIMITE_MES = '100'
    expect(mensajeLimiteIA(100)).toContain('100 preguntas/mes')
    expect(mensajeLimiteIA(100)).toContain('próximo mes')
  })

  it('inicioDelMes devuelve el1 del mes en curso en UTC', () => {
    expect(inicioDelMes(new Date('2026-03-17T12:00:00Z'))).toBe('2026-03-01T00:00:00.000Z')
    expect(inicioDelMes(new Date('2026-12-31T23:59:59Z'))).toBe('2026-12-01T00:00:00.000Z')
    expect(inicioDelMes(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:00.000Z')
  })
})
