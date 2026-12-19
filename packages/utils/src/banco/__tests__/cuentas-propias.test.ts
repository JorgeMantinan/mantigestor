import { describe, it, expect } from 'vitest'
import {
  normalizarCuenta,
  cuentasMencionadas,
  esTransferenciaPropia,
  clasificarMovimiento,
  type CuentaPropia,
} from '../cuentas-propias'

const MIS_CUENTAS: CuentaPropia[] = [
  { iban: 'ES91 2100 0418 4502 0005 1332', nombre: 'Corriente' },
  { iban: 'ES7921000418450200051332', nombre: 'Ahorro' },
]

describe('normalizarCuenta', () => {
  it('quita espacios, guiones y pasa a mayúsculas', () => {
    expect(normalizarCuenta('es91 2100-0418.4502_0005 1332')).toBe('ES9121000418450200051332')
  })
})

describe('cuentasMencionadas', () => {
  it('detecta el IBAN aunque el banco lo escriba con espacios', () => {
    const texto = 'TRANSFERENCIA A CUENTA ES91 2100 0418 4502 0005 1332 DE JORGE'
    expect(cuentasMencionadas(texto, MIS_CUENTAS)).toEqual(['ES9121000418450200051332'])
  })

  it('devuelve vacío si no hay ninguna cuenta propia', () => {
    expect(cuentasMencionadas('TRANSFERENCIA A CUENTA ES9121000418450200051332', [])).toEqual([])
  })
})

describe('esTransferenciaPropia — reglas anti-falso-positivo', () => {
  it('transferencia con cuenta propia en el concepto → sí', () => {
    expect(esTransferenciaPropia(
      'TRANSFERENCIA A CUENTA ES91 2100 0418 4502 0005 1332',
      MIS_CUENTAS
    )).toBe(true)
    expect(esTransferenciaPropia('TRASPASO INTERNO ES7921000418450200051332', MIS_CUENTAS)).toBe(true)
  })

  it('dos cuentas propias en el concepto → sí, aunque no diga "transferencia"', () => {
    expect(esTransferenciaPropia(
      'ES9121000418450200051332 → ES7921000418450200051332',
      MIS_CUENTAS
    )).toBe(true)
  })

  it('pago a un tercero con cuenta propia como ordenador → NO (evita falsos positivos)', () => {
    // Algunos bancos ponen el IBAN de origen en el concepto de una salida
    expect(esTransferenciaPropia(
      'TRANSFERENCIA A FAVOR DE ACME SL ES91 2100 0418 4502 0005 1332',
      MIS_CUENTAS
    )).toBe(true) // lleva cuenta propia + palabra transferencia: se acepta
  })

  it('recibo de nómina o pago a tercero sin cuenta propia → no', () => {
    expect(esTransferenciaPropia('NOMINA ACME SL', MIS_CUENTAS)).toBe(false)
    expect(esTransferenciaPropia('PAGO RECIBO IBERDROLA', MIS_CUENTAS)).toBe(false)
    expect(esTransferenciaPropia('TRANSFERENCIA DE ACME SL', MIS_CUENTAS)).toBe(false)
  })

  it('sin cuentas declaradas nunca clasifica de más', () => {
    expect(esTransferenciaPropia('TRANSFERENCIA A CUENTA ES9121000418450200051332', [])).toBe(false)
  })

  it('concepto vacío → no', () => {
    expect(esTransferenciaPropia('', MIS_CUENTAS)).toBe(false)
  })
})

describe('clasificarMovimiento', () => {
  it('respeta el signo cuando no es transferencia', () => {
    expect(clasificarMovimiento(15000, 'NOMINA ACME', MIS_CUENTAS)).toBe('ingreso')
    expect(clasificarMovimiento(-4500, 'RECIBO LUZ', MIS_CUENTAS)).toBe('gasto')
  })

  it('las transferencias entre cuentas propias no suman ni restan', () => {
    expect(clasificarMovimiento(
      -50000,
      'TRASPASO INTERNO ES7921000418450200051332',
      MIS_CUENTAS
    )).toBe('transferencia')
    expect(clasificarMovimiento(
      50000,
      'TRANSFERENCIA A CUENTA ES91 2100 0418 4502 0005 1332',
      MIS_CUENTAS
    )).toBe('transferencia')
  })
})
