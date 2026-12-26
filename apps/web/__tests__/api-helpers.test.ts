import { describe, it, expect, vi, afterEach } from 'vitest'
import { serverError } from '@/lib/api-helpers'

// El panel de errores (#z1) solo debe mostrar fallos REALES del servidor:
// un cuerpo JSON roto es culpa del cliente (400) y no merece fila.
describe('serverError — clasificación de errores (#z1)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('un JSON vacío/corto responde400 y NO se registra como error de servidor', async () => {
    const registrar = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // SyntaxError literal de JSON.parse('') en Node
    const roto = new SyntaxError('Unexpected end of JSON input')
    roto.name = 'SyntaxError'

    const res = serverError(roto)

    expect(res.status).toBe(400)
    const cuerpo = await res.json()
    expect(cuerpo.error).toBe('Cuerpo JSON inválido')
    expect(registrar).not.toHaveBeenCalled() // ni log ni fila en app_errores
  })

  it('un error de verdad responde500 y se loguea (y se registra)', async () => {
    const registrar = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = serverError(new Error('fallo de verdad'))

    expect(res.status).toBe(500)
    expect(registrar).toHaveBeenCalledWith('fallo de verdad')
  })

  it('otro SyntaxError que no es JSON sigue siendo500', () => {
    const registrar = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const otro = new SyntaxError('Unexpected token < in JSON at position0')
    // Simulamos un mensaje de sintaxis ajeno a JSON
    Object.defineProperty(otro, 'message', { value: 'identifier unterminated' })

    expect(serverError(otro).status).toBe(500)
    expect(registrar).toHaveBeenCalled()
  })
})
