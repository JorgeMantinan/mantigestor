import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { textoPlano, sinRepeticiones } from '@/lib/texto-llano'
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
    // Anti-repetición (#fallo2): el modelo llegó a repetir un párrafo3 veces
    expect(p).toContain('NUNCA repitas un párrafo, una frase ni un paso')
    expect(p).toContain('línea en blanco entre bloques')
  })
})

describe('sinRepeticiones — el modelo repite bloques y aquí se cortan', () => {
  it('quita líneas idénticas consecutivas (el caso real del usuario)', () => {
    const bruto = [
      'Presentar el Modelo: Presenta el modelo a través de la sede electrónica de la Agencia Tributaria.',
      'Presentar el Modelo: Presenta el modelo a través de la sede electrónica de la Agencia Tributaria.',
      'Presentar el Modelo: Presenta el modelo a través de la sede electrónica de la Agencia Tributaria.',
      'Revisar y Guardar la Documentación.',
    ].join('\n')
    expect(sinRepeticiones(bruto)).toBe(
      'Presentar el Modelo: Presenta el modelo a través de la sede electrónica de la Agencia Tributaria.\nRevisar y Guardar la Documentación.'
    )
  })

  it('quita párrafos idénticos consecutivos aunque tengan saltos', () => {
    const bruto = 'Primer párrafo.\n\nSegundo párrafo.\n\nSegundo párrafo.'
    expect(sinRepeticiones(bruto)).toBe('Primer párrafo.\n\nSegundo párrafo.')
  })

  it('normaliza mayúsculas y espacios al comparar', () => {
    expect(sinRepeticiones('HOLA  mundo\nhola Mundo')).toBe('HOLA  mundo')
  })

  it('NO toca repeticiones separadas por otra cosa (énfasis legítimo)', () => {
    const bruto = 'Dilo claro.\n\nOtra cosa.\n\nDilo claro.'
    expect(sinRepeticiones(bruto)).toBe(bruto)
  })

  it('colapsa los saltos de línea sobrantes (A\\n\\n\\nB → A\\n\\nB)', () => {
    expect(sinRepeticiones('A\n\n\nB')).toBe('A\n\nB')
  })
})
