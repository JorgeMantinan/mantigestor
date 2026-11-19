import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { POST } from '@/app/api/facturas/importar-extracto/route'

// ── mocks ────────────────────────────────────────────────────────────────
vi.mock('@/lib/api-helpers', async (importOriginal) => {
  const original = (await importOriginal()) as Record<string, unknown>
  return {
    ...original,
    getAuthenticatedUser: vi.fn(async () => ({ id: 'user-test' })),
  }
})

vi.mock('@/lib/rate-limit-ip', () => ({
  rateLimitByIp: vi.fn(async () => ({ success: true })),
}))

// Export ABANCA: cabecera con Saldo antes de Importe, importes con punto
// decimal + "EUR" y pie de página legal (causa raíz del 500 original)
const CSV_ABANCA = `Fecha;Concepto;Saldo;Importe;Fecha operación;Fecha valor
01-01-2022;COMIS.MAX.SROJO 31-12-21 SOBRE 372,82 EUR;-389.6 EUR;-16.78 EUR;2021-12-31T00:00:00;2021-12-31T00:00:00
03-01-2022;OCASO, S.A. SEGUROS/REASEGUROS (LA CORU);-431.1 EUR;-41.5 EUR;2022-01-03T00:00:00;2022-01-03T00:00:00
14-10-2022;DIPUTACION DE A CORUÑA;2866.21 EUR;-5.72 EUR;2022-10-14T00:00:00;2022-10-14T00:00:00

Le informamos de que este depósito está garantizado y por tanto no está excluido de la garantía del Fondo de Garantía de Depósitos de Entidades de Crédito, salvo si es uno de los depósitos indicados en el art. 4.4 del R.D. 2.606/1996, de 20 de diciembre.`

function request(body: unknown): NextRequest {
  return new Request('http://localhost/api/facturas/importar-extracto', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/facturas/importar-extracto', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('parsea el CSV de ABANCA sin 500 y con importes y fechas correctos', async () => {
    const res = await POST(request({ csv: CSV_ABANCA, formato: 'generico' }))
    expect(res.status).toBe(200)

    const data = await res.json()
    expect(data.total).toBe(3)
    expect(data.gastos).toBe(3)
    expect(data.ingresos).toBe(0)

    // Columnas invertidas: el importe va en la 4ª columna, no en la 3ª
    expect(data.movimientos[0]).toMatchObject({
      fecha: '2022-01-01',
      importe: -1678,
      saldo: -38960,
      tipo: 'gasto',
    })
    expect(data.movimientos[2]).toMatchObject({ fecha: '2022-10-14', importe: -572 })

    // El pie de página no se cuela como movimiento
    expect(data.movimientos.some((m: { concepto: string }) => m.concepto.startsWith('Le informamos'))).toBe(false)
  })

  it('devuelve 400 con mensaje claro si no hay movimientos legibles (no 500)', async () => {
    const res = await POST(request({ csv: 'Esto no es un extracto\nTampoco esto', formato: 'generico' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('No se han podido leer movimientos')
  })

  it('acepta el formato csv_abanca', async () => {
    const res = await POST(request({ csv: CSV_ABANCA, formato: 'csv_abanca' }))
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.total).toBe(3)
    expect(data.movimientos[0]).toMatchObject({ fecha: '2022-01-01', importe: -1678 })
  })

  it('valida el formato', async () => {
    const res = await POST(request({ csv: CSV_ABANCA, formato: 'inventado' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('formato inválido')
  })

  it('valida que csv sea texto', async () => {
    const res = await POST(request({ csv: '', formato: 'generico' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('csv requerido')
  })
})
