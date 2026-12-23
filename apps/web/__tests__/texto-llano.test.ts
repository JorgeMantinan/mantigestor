import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { textoPlano } from '@/lib/texto-llano'
import { promptSistemaIA } from '@/lib/guia-app'

describe('textoPlano — el chat no pinta Markdown literal (#z5)', () => {
  it('quita las negritas sin tocar el contenido ni las cifras', () => {
    expect(textoPlano('El IVA **del trimestre** son420 €.')).toBe('El IVA del trimestre son420 €.')
    expect(textoPlano('***ojo*** con los plazos de pago')).toBe('ojo con los plazos de pago')
    expect(textoPlano('**100 €** y **200 €**')).toBe('100 € y 200 €')
  })

  it('convierte los enlaces markdown en texto legible con la ruta', () => {
    expect(textoPlano('Pulsa [Facturas](/gestoria/facturas) para verlas')).toBe(
      'Pulsa Facturas (/gestoria/facturas) para verlas'
    )
  })

  it('quita títulos y backticks pero conserva lo de dentro', () => {
    expect(textoPlano('### Modelo303\nEl campo `IVA repercutido` es el que buscas.')).toBe(
      'Modelo303\nEl campo IVA repercutido es el que buscas.'
    )
  })

  it('NO toca lo que no es Markdown (envs, multiplicaciones, fechas)', () => {
    expect(textoPlano('IA_PAGA_PRECIO_EUR_MILLON')).toBe('IA_PAGA_PRECIO_EUR_MILLON')
    expect(textoPlano('2 * 3 * 4 = 24')).toBe('2 * 3 * 4 = 24')
    expect(textoPlano('Vence el10/12/2026')).toBe('Vence el10/12/2026')
    expect(textoPlano('Un ** sin cerrar')).toBe('Un ** sin cerrar')
    expect(textoPlano('Texto llano, sin nada raro.')).toBe('Texto llano, sin nada raro.')
  })

  it('es idempotente (aplicarlo dos veces da lo mismo)', () => {
    const bruto = '### Título\nEsto es **importante** y [enlace](/ajustes).'
    expect(textoPlano(textoPlano(bruto))).toBe(textoPlano(bruto))
  })

  it('el chat limpia el Markdown al pintar (comprobación del componente)', () => {
    const fuente = fs.readFileSync(
      path.join(__dirname, '..', 'components', 'ai', 'texto-con-rutas.tsx'),
      'utf8'
    )
    expect(fuente).toContain('textoPlano(')
  })

  it('el prompt del asistente prohíbe el Markdown y pide prosa llana', () => {
    const p = promptSistemaIA()
    expect(p).toContain('ESTILO DE RESPUESTA')
    expect(p).toContain('NADA de Markdown')
    expect(p).toContain('Prosa llana')
  })
})
