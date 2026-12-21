import { describe, it, expect } from 'vitest'
import {
  PerfilConfigSchema,
  ImportSchema,
  COLUMNAS_PERMITIDAS,
  COLUMNAS_PROHIBIDAS,
} from '@/lib/configuracion'

describe('exportar/importar configuración (#u)', () => {
  it('SEGURIDAD: jamás se importan identidad, suscripción ni facturas', () => {
    for (const prohibida of COLUMNAS_PROHIBIDAS) {
      expect(COLUMNAS_PERMITIDAS).not.toContain(prohibida)
    }
    // Lo que SÍ viaja en el JSON
    for (const permitida of ['comunidadFiscal', 'perfilFiscal', 'cuentasBancarias', 'chatPreferencias', 'notasPie']) {
      expect(COLUMNAS_PERMITIDAS).toContain(permitida)
    }
    expect(COLUMNAS_PERMITIDAS).toHaveLength(8)
  })

  it('acepta un JSON exportado válido', () => {
    const json = {
      version: 1,
      exportedAt: '2026-12-21T10:00:00.000Z',
      datos: {
        perfil: {
          comunidadFiscal: 'Madrid (Comunidad de)',
          perfilFiscal: 'autonomo',
          cuentasBancarias: JSON.stringify([{ iban: 'ES9121000418450200051332' }]),
        },
        preferenciasNotificaciones: [
          { canal: 'email', categoria: 'todos', diasAntelacion: 15, activo: true },
        ],
      },
    }
    expect(ImportSchema.safeParse(json).success).toBe(true)
  })

  it('rechaza valores fuera de enumeración o rangos', () => {
    expect(ImportSchema.safeParse({
      datos: { perfil: { perfilFiscal: 'ninja' } },
    }).success).toBe(false)

    expect(ImportSchema.safeParse({
      datos: { preferenciasNotificaciones: [{ canal: 'sms', categoria: 'iva', diasAntelacion: 10, activo: true }] },
    }).success).toBe(false)

    expect(ImportSchema.safeParse({
      datos: { preferenciasNotificaciones: [{ canal: 'email', categoria: 'iva', diasAntelacion: -1, activo: true }] },
    }).success).toBe(false)
  })

  it('el esquema de perfil individual valida sus campos', () => {
    expect(PerfilConfigSchema.safeParse({ monedaPorDefecto: 'EUR', idiomaFactura: 'es' }).success).toBe(true)
    expect(PerfilConfigSchema.safeParse({ monedaPorDefecto: 'X'.repeat(50) }).success).toBe(false)
    // Campos desconocidos se ignoran (no escriben en la BD: lo filtra la route)
    expect(PerfilConfigSchema.safeParse({ email: 'nadie@x.com' }).success).toBe(true)
  })
})
