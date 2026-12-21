import { describe, it, expect } from 'vitest'
import { redactarOportunidades, type DatosOportunidades } from '@/lib/ia-oportunidades'

const vacio: DatosOportunidades = {
  movimientosSinConciliar: 0,
  vencidas: { cantidad: 0, totalEuros: 0 },
  porVencer: { cantidad: 0, totalEuros: 0 },
  duplicados: 0,
}

describe('propuestas proactivas (#k)', () => {
  it('sin situaciones abiertas no se añade nada al prompt', () => {
    expect(redactarOportunidades(vacio)).toBe('')
  })

  it('redacta cada situación con sus cifras', () => {
    const texto = redactarOportunidades({
      movimientosSinConciliar: 7,
      vencidas: { cantidad: 2, totalEuros: 450 },
      porVencer: { cantidad: 3, totalEuros: 1234 },
      duplicados: 1,
    })

    expect(texto).toContain('7 movimientos de banco SIN CONCILIAR')
    expect(texto).toContain('2 facturas VENCIDAS por 450 €')
    // El formato numérico depende del ICU del entorno: se comprueba el valor
    expect(texto).toContain(`3 facturas que VENCEN ESTA SEMANA por 1234 €`)
    expect(texto).toContain('1 posible(s) FACTURA(S) DUPLICADA(S)')
    expect(texto).toContain('consultar_duplicados') // ofrece la herramienta real
    expect(texto).toContain('conciliar_movimiento') // ofrece la herramienta real
    expect(texto.split('\n')).toHaveLength(4)
  })

  it('solo pinta las que tienen datos (cero no genera ruido)', () => {
    const texto = redactarOportunidades({
      movimientosSinConciliar: 0,
      vencidas: { cantidad: 0, totalEuros: 0 },
      porVencer: { cantidad: 1, totalEuros: 99 },
      duplicados: 0,
    })
    expect(texto.split('\n')).toHaveLength(1)
    expect(texto).toContain('VENCEN ESTA SEMANA')
    expect(texto).not.toContain('SIN CONCILIAR')
    expect(texto).not.toContain('VENCIDAS')
    expect(texto).not.toContain('DUPLICADA')
  })
})
