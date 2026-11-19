import { describe, it, expect } from 'vitest'
import {
  parsearExtracto,
  parsearFechaSegura,
  parsearLineaCSV,
  normalizarFecha,
  eurosACentimosFlexible,
  fechaISOLocal,
} from '../importar-extracto'

const CSV_SANTANDER = `Banco Santander
Extracto de cuenta
IBAN: ES12345678901234567890
Periodo: Enero 2024
Saldo inicial: 3500,00
Fecha;Concepto;Importe;Saldo
15/01/2024;NOMINA EMPRESA SL;1500,00;5000,00
20/01/2024;TRANSFERENCIA BIZUM;-45,50;4954,50
01/02/2024;RECIBO LUZ IBERDROLA;-120,00;4834,50`

const CSV_BBVA = `Fecha;Hora;Concepto;Importe;Saldo
15/01/2024;10:30;NOMINA;1500,00;5000,00
20/01/2024;12:00;BIZUM PAGO;-45,50;4954,50`

const CSV_GENERICO = `Fecha;Concepto;Importe;Saldo
15/01/2024;NOMINA;1500,00;5000,00
20/01/2024;PAGO CLIENTE;-200,00;4800,00`

const CSV_COMAS = `Fecha,Concepto,Importe,Saldo
01/03/2024,ALQUILER,-800,00,4200,00`

describe('parsearExtracto', () => {
  it('parsea CSV Santander', () => {
    const r = parsearExtracto(CSV_SANTANDER, 'csv_santander')
    expect(r).toHaveLength(3)
    expect(r[0]!.concepto).toContain('NOMINA')
    expect(r[0]!.importe).toBe(150000)
    expect(r[1]!.importe).toBe(-4550)
    expect(r[2]!.importe).toBe(-12000)
  })

  it('parsea CSV BBVA', () => {
    const r = parsearExtracto(CSV_BBVA, 'csv_bbva')
    expect(r).toHaveLength(2)
    expect(r[0]!.concepto).toBe('NOMINA')
    expect(r[0]!.importe).toBe(150000)
  })

  it('parsea CSV genérico', () => {
    const r = parsearExtracto(CSV_GENERICO, 'generico')
    expect(r).toHaveLength(2)
    expect(r[0]!.concepto).toBe('NOMINA')
    expect(r[1]!.importe).toBe(-20000)
  })

  it('parsea CSV con comas', () => {
    const r = parsearExtracto(CSV_COMAS, 'generico')
    expect(r).toHaveLength(1)
    expect(r[0]!.concepto).toBe('ALQUILER')
    expect(r[0]!.importe).toBe(-80000)
  })

  it('filtra líneas vacías', () => {
    const csv = `Fecha;Concepto;Importe;Saldo\n15/01/2024;PAGO;100,00;5000,00\n\n`
    const r = parsearExtracto(csv, 'generico')
    expect(r).toHaveLength(1)
  })

  it('devuelve fechas válidas', () => {
    const r = parsearExtracto(CSV_SANTANDER, 'csv_santander')
    expect(r[0]!.fecha).toBeInstanceOf(Date)
    expect(Number.isNaN(r[0]!.fecha.getTime())).toBe(false)
  })

  it('devuelve saldo en céntimos', () => {
    const r = parsearExtracto(CSV_SANTANDER, 'csv_santander')
    expect(r[0]!.saldo).toBe(500000)
  })
})

// ============================================================
// Regresión: export ABANCA (Fecha;Concepto;Saldo;Importe, importes
// con punto decimal, "EUR" y pie de página legal) → 500 en la API
// ============================================================

const CSV_ABANCA = `Fecha;Concepto;Saldo;Importe;Fecha operación;Fecha valor
01-01-2022;COMIS.MAX.SROJO 31-12-21 SOBRE 372,82 EUR;-389.6 EUR;-16.78 EUR;2021-12-31T00:00:00;2021-12-31T00:00:00
03-01-2022;OCASO, S.A. SEGUROS/REASEGUROS (LA CORU);-431.1 EUR;-41.5 EUR;2022-01-03T00:00:00;2022-01-03T00:00:00
14-10-2022;DIPUTACION DE A CORUÑA;2866.21 EUR;-5.72 EUR;2022-10-14T00:00:00;2022-10-14T00:00:00

Le informamos de que este depósito está garantizado y por tanto no está excluido de la garantía del Fondo de Garantía de Depósitos de Entidades de Crédito, salvo si es uno de los depósitos indicados en el art. 4.4 del R.D. 2.606/1996, de 20 de diciembre.`

describe('parsearExtracto — CSV genérico ABANCA (pie de página + columnas invertidas)', () => {
  it('no lanza al pasar los movimientos por toISOString (raíz del 500)', () => {
    const r = parsearExtracto(CSV_ABANCA, 'generico')
    expect(r).toHaveLength(3)
    expect(() => r.map(m => m.fecha.toISOString().slice(0, 10))).not.toThrow()
  })

  it('descarta el pie de página legal (sin fecha parseable)', () => {
    const r = parsearExtracto(CSV_ABANCA, 'generico')
    expect(r.every(m => m.concepto.startsWith('Le informamos'))).toBe(false)
    expect(r.map(m => m.concepto)).not.toContain('')
  })

  it('lee Importe y Saldo según la cabecera (no por posición fija)', () => {
    const r = parsearExtracto(CSV_ABANCA, 'generico')
    // Columnas: Fecha;Concepto;Saldo;Importe → el importe es la 4ª, no la 3ª
    expect(r[0]!.importe).toBe(-1678)   // -16,78 EUR
    expect(r[0]!.saldo).toBe(-38960)    // -389,60 EUR
    expect(r[1]!.importe).toBe(-4150)   // -41,50 EUR
    expect(r[2]!.importe).toBe(-572)    // -5,72 EUR
    expect(r[2]!.saldo).toBe(286621)    // 2.866,21 EUR
  })

  it('conserva la fecha real (día local, no día anterior)', () => {
    const r = parsearExtracto(CSV_ABANCA, 'generico')
    expect(fechaISOLocal(r[0]!.fecha)).toBe('2022-01-01')
    expect(fechaISOLocal(r[1]!.fecha)).toBe('2022-01-03')
    expect(fechaISOLocal(r[2]!.fecha)).toBe('2022-10-14')
  })

  it('no parte conceptos que contienen comas', () => {
    const r = parsearExtracto(CSV_ABANCA, 'generico')
    expect(r[1]!.concepto).toBe('OCASO, S.A. SEGUROS/REASEGUROS (LA CORU)')
    expect(r[2]!.concepto).toBe('DIPUTACION DE A CORUÑA')
  })

  it('admite fin de línea Windows (CRLF)', () => {
    const r = parsearExtracto(CSV_ABANCA.replace(/\n/g, '\r\n'), 'generico')
    expect(r).toHaveLength(3)
    expect(r[0]!.importe).toBe(-1678)
  })

  it('devuelve lista vacía si no hay movimientos legibles (la API responde 400, no 500)', () => {
    expect(parsearExtracto('Esto no es un extracto\nNada parecido', 'generico')).toEqual([])
  })

  it('el formato csv_abanca da el mismo resultado y tolera líneas previas', () => {
    const conPrevias = 'ABANCA\nCuenta: ES12 3456 7890 1234 5678 90\n\n' + CSV_ABANCA
    const r = parsearExtracto(conPrevias, 'csv_abanca')
    expect(r).toHaveLength(3)
    expect(r[0]!.importe).toBe(-1678)
    expect(r[0]!.saldo).toBe(-38960)
    expect(fechaISOLocal(r[0]!.fecha)).toBe('2022-01-01')
    expect(r[1]!.concepto).toBe('OCASO, S.A. SEGUROS/REASEGUROS (LA CORU)')
  })

  it('csv_abanca descarta el pie de página legal', () => {
    expect(parsearExtracto(CSV_ABANCA, 'csv_abanca')).toHaveLength(3)
  })
})

describe('utilidades de fecha e importe del extracto', () => {
  it('normalizarFecha entiende fechas ISO sin alterarlas', () => {
    expect(normalizarFecha('2021-12-31')).toBe('2021-12-31')
    expect(normalizarFecha('31/12/2021')).toBe('2021-12-31')
    expect(normalizarFecha('31-12-21')).toBe('2021-12-31')
    expect(normalizarFecha('texto aleatorio')).toBe('')
  })

  it('parsearFechaSegura devuelve null en vez de un Date inválido', () => {
    expect(parsearFechaSegura('01-01-2022')).toBeInstanceOf(Date)
    expect(parsearFechaSegura('Le informamos de que el R.D. 2.606/1996...')).toBeNull()
    expect(parsearFechaSegura('')).toBeNull()
    expect(parsearFechaSegura('Fecha')).toBeNull()
  })

  it('fechaISOLocal no retrocede un día respecto al valor local', () => {
    expect(fechaISOLocal(new Date(2022, 0, 1))).toBe('2022-01-01')
    expect(fechaISOLocal(new Date(2022, 11, 31))).toBe('2022-12-31')
  })

  it('eurosACentimosFlexible admite coma y punto decimal, divisa y miles', () => {
    expect(eurosACentimosFlexible('-16.78 EUR')).toBe(-1678)
    expect(eurosACentimosFlexible('-389.6 EUR')).toBe(-38960)
    expect(eurosACentimosFlexible('1.234,56')).toBe(123456)
    expect(eurosACentimosFlexible('1.500')).toBe(150000)
    expect(eurosACentimosFlexible('1.234.567')).toBe(123456700)
    expect(eurosACentimosFlexible('1500,00 €')).toBe(150000)
    expect(eurosACentimosFlexible('texto sin importe')).toBeNull()
    expect(eurosACentimosFlexible('')).toBeNull()
  })

  it('parsearLineaCSV no parte conceptos con comas si el separador es ";"', () => {
    expect(parsearLineaCSV('05-01-2022;FINCAS, S.L. LIMPIEZA;100 EUR;50 EUR')).toEqual([
      '05-01-2022', 'FINCAS, S.L. LIMPIEZA', '100 EUR', '50 EUR',
    ])
    expect(parsearLineaCSV('01/03/2024,ALQUILER,-800,00')).toEqual([
      '01/03/2024', 'ALQUILER', '-800', '00',
    ])
  })
})
