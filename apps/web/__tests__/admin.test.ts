import { describe, it, expect, afterEach } from 'vitest'
import { esAdmin, emparejarValoraciones, type FilaChat } from '@/lib/admin'

afterEach(() => {
  delete process.env.ADMIN_CORREOS
})

describe('esAdmin — ADMIN_CORREOS', () => {
  it('sin env nadie es admin', () => {
    delete process.env.ADMIN_CORREOS
    expect(esAdmin('jorgemantinanmontero@gmail.com')).toBe(false)
  })

  it('con la lista, solo los correos listados', () => {
    process.env.ADMIN_CORREOS = 'JorgeMantinanMontero@gmail.com , otro@x.com'
    expect(esAdmin('jorgemantinanmontero@gmail.com')).toBe(true)
    expect(esAdmin('JORGEMANTINANMONTERO@GMAIL.COM')).toBe(true) // mayúsculas
    expect(esAdmin('otro@x.com')).toBe(true)
    expect(esAdmin('nadie@x.com')).toBe(false)
    expect(esAdmin(null)).toBe(false)
    expect(esAdmin('')).toBe(false)
  })

  it('una lista vacía o con basura no da acceso', () => {
    process.env.ADMIN_CORREOS = ' ,  '
    expect(esAdmin('cualquiera@x.com')).toBe(false)
    process.env.ADMIN_CORREOS = '@sin-arroba'
    expect(esAdmin('@sin-arroba')).toBe(true) // literal, sin inventar
  })
})

describe('emparejarValoraciones — preguntas fallidas (#18)', () => {
  const fila = (rol: string, contenido: string, extra: Partial<FilaChat> = {}): FilaChat => ({
    rol,
    contenido,
    creadoEn: '2026-12-19T10:00:00.000Z',
    perfilId: 'perfil-12345678-abc',
    ...extra,
  })

  it('empareja cada respuesta valorada con la pregunta que la provocó', () => {
    // Orden DESC: lo más reciente primero
    const filas = [
      fila('assistant', 'Tienes3 gastos por400 €', { feedback: 'no_util' }),
      fila('user', '¿Cuánto llevo de gastos?'),
      fila('assistant', 'El303 se presenta en abril', { feedback: 'util' }),
      fila('user', '¿Cuándo es el303?'),
      fila('assistant', 'Hola, ¿en qué te ayudo?'),
    ]

    const r = emparejarValoraciones(filas)
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({
      valor: 'no_util',
      pregunta: '¿Cuánto llevo de gastos?',
      respuesta: 'Tienes3 gastos por400 €',
      perfil: 'perfil-1',
    })
    expect(r[1]).toMatchObject({
      valor: 'util',
      pregunta: '¿Cuándo es el303?',
      respuesta: 'El303 se presenta en abril',
    })
  })

  it('ignora las respuestas sin valorar', () => {
    const filas = [
      fila('assistant', 'Respuesta sin valorar'),
      fila('user', 'Pregunta'),
      fila('assistant', 'Otra sin valorar'),
      fila('user', 'Otra pregunta'),
    ]
    expect(emparejarValoraciones(filas)).toEqual([])
  })

  it('si no encuentra la pregunta (no hay user), la deja vacía en vez de fallar', () => {
    const filas = [fila('assistant', 'Respuesta huérfana', { feedback: 'util' })]
    const r = emparejarValoraciones(filas)
    expect(r).toHaveLength(1)
    expect(r[0]!.pregunta).toBe('')
  })

  it('respeta el límite y recorta los textos largos', () => {
    const larga = 'x'.repeat(500)
    const filas = Array.from({ length: 6 }, (_, i) => [
      fila('assistant', larga, { feedback: 'util', creadoEn: `2026-12-19T10:0${i}:00.000Z` }),
      fila('user', larga, { creadoEn: `2026-12-19T10:0${i}:01.000Z` }),
    ]).flat()

    const r = emparejarValoraciones(filas, 3)
    expect(r).toHaveLength(3)
    expect(r[0]!.pregunta.length).toBeLessThanOrEqual(200)
    expect(r[0]!.respuesta.length).toBeLessThanOrEqual(200)
  })
})
