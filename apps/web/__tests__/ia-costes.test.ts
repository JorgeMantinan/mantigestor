import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { precioSlot, calcularCostes, costeTotal, formatoEuro } from '@/lib/ia-costes'
import type { ResumenSlotIA } from '@/lib/ia-metricas'

function resumen(slot: string, tokens: number, llamadas = 1): ResumenSlotIA {
  return { slot, llamadas, fallos: 0, tokens, msMedio: 100, ultimoMs: 100, ultimoOk: true, ultimo: '' }
}

describe('coste € por proveedor (#z4)', () => {
  const originales: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const k of Object.keys(process.env)) {
      if (k.startsWith('IA_') && k.endsWith('_PRECIO_EUR_MILLON')) originales[k] = process.env[k]
    }
  })

  afterEach(() => {
    for (const [k, v] of Object.entries(originales)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    for (const k of Object.keys(process.env)) {
      if (k.startsWith('IA_') && k.endsWith('_PRECIO_EUR_MILLON')) delete process.env[k]
    }
  })

  it('sin env no hay precio (null: nunca se inventa)', () => {
    expect(precioSlot('paga')).toBeNull()
    process.env.IA_PAGA_PRECIO_EUR_MILLON = '2,5' // no es número válido
    expect(precioSlot('paga')).toBeNull()
    process.env.IA_PAGA_PRECIO_EUR_MILLON = '   ' // vacía
    expect(precioSlot('paga')).toBeNull()
  })

  it('env a0 = modelo gratis (0, distinto de "sin precio")', () => {
    process.env.IA_GRATIS_PRECIO_EUR_MILLON = '0'
    expect(precioSlot('gratis')).toBe(0)
    const costes = calcularCostes([resumen('gratis', 1_000_000)], 30)
    expect(costes[0]!.precioEurMillon).toBe(0)
    expect(costes[0]!.costeEur).toBe(0)
  })

  it('lee el precio de la env IA_<SLOT>_PRECIO_EUR_MILLON', () => {
    process.env.IA_PAGA_PRECIO_EUR_MILLON = '2'
    expect(precioSlot('paga')).toBe(2)
    expect(precioSlot('gratis')).toBeNull() // cada slot tiene su env
    // El nombre se mayúscula: el slot puede venir en minúsculas
    expect(precioSlot('PAGA')).toBe(2)
  })

  it('calcula el coste del rango y lo extrapola a30 días', () => {
    process.env.IA_PAGA_PRECIO_EUR_MILLON = '2' //2 € por millón
    const costes = calcularCostes([resumen('paga', 500_000, 40)], 7)

    expect(costes).toHaveLength(1)
    expect(costes[0]!.costeEur).toBe(1) //0,5 M ×2 €
    //7 días →×(30/7)
    expect(costes[0]!.mesEur).toBeCloseTo(4.2857, 3)
  })

  it('con precio0 el coste sale0 y se ordena de más caro a menos', () => {
    process.env.IA_GRATIS_PRECIO_EUR_MILLON = '1'
    const costes = calcularCostes(
      [resumen('gratis', 2_000_000), resumen('paga', 1_000_000), resumen('local', 500_000)],
      30
    )

    expect(costes.map(c => c.slot)).toEqual(['gratis', 'local', 'paga']) // el empate a0, alfabético
    expect(costes[0]!.costeEur).toBe(2)
    expect(costes[1]!.costeEur).toBe(0)
    expect(costes[2]!.costeEur).toBe(0)
  })

  it('suma el total del rango y del mes', () => {
    process.env.IA_PAGA_PRECIO_EUR_MILLON = '4'
    process.env.IA_LOCAL_PRECIO_EUR_MILLON = '1'
    const total = costeTotal(calcularCostes([resumen('paga', 1_000_000), resumen('local', 1_000_000)], 30))

    expect(total.costeEur).toBe(5) //4 +1
    expect(total.mesEur).toBe(5) //30 días = sin extrapolación
  })

  it('formatea en euros con decimales solo cuando hace falta', () => {
    expect(formatoEuro(1)).toContain('1')
    expect(formatoEuro(0)).toContain('0')
    expect(formatoEuro(0.0004)).toContain('0,0004')
  })
})
