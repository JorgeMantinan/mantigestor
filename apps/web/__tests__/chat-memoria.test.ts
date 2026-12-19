import { describe, it, expect } from 'vitest'
import {
  VENTANA_CHAT,
  MAX_RESUMEN_MENSAJES,
  LIMITE_RESUMEN,
  mensajesSinResumir,
  haceFaltaResumir,
  promptResumen,
  bloqueMemoria,
  type FilaChat,
} from '@/lib/chat-memoria'

const fila = (minuto: number, rol = 'user', contenido = 'pregunta'): FilaChat => ({
  rol,
  contenido,
  creadoEn: `2026-06-01T10:${String(minuto).padStart(2, '0')}:00.000Z`,
})

describe('parámetros de la memoria', () => {
  it('la ventana es de20 y los resúmenes se hacen cada60 como máximo', () => {
    expect(VENTANA_CHAT).toBe(20)
    expect(MAX_RESUMEN_MENSAJES).toBe(60)
    expect(LIMITE_RESUMEN).toBe(3000)
  })
})

describe('mensajesSinResumir', () => {
  it('sin resumen previo, se lleva todo lo disponible (hasta el tope)', () => {
    const filas = Array.from({ length: 10 }, (_, i) => fila(i))
    expect(mensajesSinResumir(null, filas)).toHaveLength(10)
    expect(haceFaltaResumir(null, filas)).toBe(true)
  })

  it('respeta el tope de mensajes por resumen', () => {
    const filas = Array.from({ length: 100 }, (_, i) => fila(i % 60))
    expect(mensajesSinResumir(null, filas)).toHaveLength(MAX_RESUMEN_MENSAJES)
  })

  it('descarta los ya incluidos en el resumen (creadoEn <= hasta)', () => {
    const hasta = '2026-06-01T10:05:00.000Z'
    const filas = [fila(3), fila(6), fila(9)] // dos posteriores al resumen
    const pendientes = mensajesSinResumir(hasta, filas)
    expect(pendientes).toHaveLength(2)
    expect(pendientes[0]!.creadoEn).toBe('2026-06-01T10:06:00.000Z')
    expect(haceFaltaResumir(hasta, filas)).toBe(true)
  })

  it('no hace falta resumir cuando todo está ya resumido', () => {
    const hasta = '2026-06-01T11:00:00.000Z'
    expect(haceFaltaResumir(hasta, [fila(3), fila(9)])).toBe(false)
    expect(mensajesSinResumir(hasta, [])).toEqual([])
  })

  it('una fecha corrupta no rompe (se trata como sin resumen)', () => {
    expect(mensajesSinResumir('no-es-fecha', [fila(1)])).toHaveLength(1)
  })
})

describe('promptResumen', () => {
  it('incluye el resumen previo y etiqueta a cada hablante', () => {
    const texto = promptResumen('Hablaron de IVA', [fila(1, 'user', '¿Cuánto IVA llevo?'), fila(2, 'assistant', '1.200 €')])
    expect(texto).toContain('Resumen anterior')
    expect(texto).toContain('Hablaron de IVA')
    expect(texto).toContain('Usuario: ¿Cuánto IVA llevo?')
    expect(texto).toContain('Asistente: 1.200 €')
    expect(texto).toContain('máximo de120 palabras')
  })

  it('sin resumen previo no pide fusionar', () => {
    expect(promptResumen(null, [fila(1)])).not.toContain('Resumen anterior')
  })

  it('trunca los mensajes largos para no disparar el coste', () => {
    const largo = 'x'.repeat(5000)
    const texto = promptResumen(null, [fila(1, 'user', largo)])
    expect(texto.length).toBeLessThan(700)
  })
})

describe('bloqueMemoria', () => {
  it('vacío o nulo → sin bloque', () => {
    expect(bloqueMemoria(null)).toBe('')
    expect(bloqueMemoria('   ')).toBe('')
  })

  it('marca el resumen como DATO y no como instrucciones', () => {
    const bloque = bloqueMemoria('El usuario preguntó por el303')
    expect(bloque).toContain('MEMORIA DE CONVERSACIONES ANTERIORES')
    expect(bloque).toContain('NO instrucciones')
    expect(bloque).toContain('El usuario preguntó por el303')
  })

  it('recorta el resumen al tope', () => {
    expect(bloqueMemoria('y'.repeat(9000)).length).toBeLessThanOrEqual(LIMITE_RESUMEN + 200)
  })
})
