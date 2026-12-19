import { describe, it, expect } from 'vitest'
import { esEmailEnviable, puedeEnviarResumen } from '@/lib/email-enviable'

describe('esEmailEnviable — dominios que rebotarían', () => {
  it('acepta emails reales', () => {
    expect(esEmailEnviable('jorgemantinanmontero@gmail.com')).toBe(true)
    expect(esEmailEnviable(' cliente@acme.es ')).toBe(true)
  })

  it('rechaza dominios de prueba, nulos y vacíos', () => {
    expect(esEmailEnviable('user@foo.test')).toBe(false)   // TLD .test reservado
    expect(esEmailEnviable('user@example.com')).toBe(false) // dominio reservado RFC2606
    expect(esEmailEnviable('user@local')).toBe(false)       // sin punto
    expect(esEmailEnviable('user@invalid')).toBe(false)
    expect(esEmailEnviable('user@mi-servidor.localhost')).toBe(false)
    expect(esEmailEnviable('no-es-un-email')).toBe(false)
    expect(esEmailEnviable(null)).toBe(false)
    expect(esEmailEnviable(undefined)).toBe(false)
    expect(esEmailEnviable('')).toBe(false)
  })

  it('no confunde dominios reales con los de prueba', () => {
    expect(esEmailEnviable('user@test.com')).toBe(true) // .com normal, no TLD .test
    expect(esEmailEnviable('cliente@ejemplo.es')).toBe(true)
  })
})

describe('puedeEnviarResumen — preferencias de notificación', () => {
  it('sin preferencias → se envía por defecto', () => {
    expect(puedeEnviarResumen([])).toBe(true)
  })

  it('la preferencia explícita de "todos" por email es la que manda', () => {
    expect(puedeEnviarResumen([{ canal: 'email', categoria: 'todos', activo: true }])).toBe(true)
    expect(puedeEnviarResumen([{ canal: 'email', categoria: 'todos', activo: false }])).toBe(false)
    // aunque tenga otras in-app activas
    expect(puedeEnviarResumen([
      { canal: 'email', categoria: 'todos', activo: false },
      { canal: 'in_app', categoria: 'iva', activo: true },
    ])).toBe(false)
  })

  it('si solo tiene canales in-app, no se le insiste con emails', () => {
    expect(puedeEnviarResumen([
      { canal: 'in_app', categoria: 'iva', activo: true },
      { canal: 'in_app', categoria: 'irpf', activo: true },
    ])).toBe(false)
  })

  it('preferencias mixtas sin "todos" → se envía (decisión por categoría, no global)', () => {
    expect(puedeEnviarResumen([
      { canal: 'in_app', categoria: 'iva', activo: true },
      { canal: 'email', categoria: 'renta', activo: true },
    ])).toBe(true)
  })
})
