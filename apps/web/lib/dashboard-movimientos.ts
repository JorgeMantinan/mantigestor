// ============================================================
// INTEGRACIÓN DE MOVIMIENTOS DE BANCO EN EL DASHBOARD
// Los KPIs del dashboard se calculaban solo con facturas + nóminas;
// aquí se suman los movimientos importados (movimientos_banco) sin
// doble cómputo: los ya conciliados con una factura se excluyen porque
// esa factura ya cuenta en los totales.
// ============================================================

export interface MovimientoBancoDashboard {
  fecha: string
  /** céntimos, negativo = cargo (gasto) */
  importe: number
  conciliado: boolean
  /** 'transferencia' = dinero movido entre cuentas propias: no suma */
  categoria?: string | null
}

/** Forma mínima que consumen los gráficos ChartIngresosGastos / ChartCashflow */
export interface ConceptoGrafico {
  tipo: 'ingreso' | 'gasto'
  total: number
  fechaEmision: string
}

export interface TotalesBanco {
  abonos: number
  cargos: number
  neto: number
  cantidadAbonos: number
  cantidadCargos: number
  cantidad: number
}

export const TOTALES_BANCO_VACIOS: TotalesBanco = {
  abonos: 0,
  cargos: 0,
  neto: 0,
  cantidadAbonos: 0,
  cantidadCargos: 0,
  cantidad: 0,
}

/**
 * Mes (1-12) a partir de la parte de fecha del ISO.
 * No usar `new Date(fecha).getMonth()`: con sufijo Z y zona local UTC+1/2
 * el 1 de enero caería en diciembre.
 */
export function mesDeFecha(iso: string): number {
  const mes = Number(iso.slice(5, 7))
  return mes >= 1 && mes <= 12 ? mes : 0
}

/** Año (ej. 2022) a partir de la parte de fecha del ISO. */
export function anioDeFecha(iso: string): number {
  const anyo = Number(iso.slice(0, 4))
  return Number.isFinite(anyo) && anyo > 1900 ? anyo : 0
}

/**
 * Suma abonos y cargos de los movimientos **no conciliados** (en céntimos).
 * Se excluyen:
 * - los conciliados: su factura ya está contabilizada aparte.
 * - las transferencias entre cuentas propias: es el mismo dinero moviéndose,
 *   no un ingreso ni un gasto (ver lib/cuentas-bancarias.ts).
 */
export function totalesBanco(movimientos: MovimientoBancoDashboard[]): TotalesBanco {
  const totales = { ...TOTALES_BANCO_VACIOS }

  for (const m of movimientos) {
    if (m.conciliado) continue
    if (m.categoria === 'transferencia') continue
    if (m.importe >= 0) {
      totales.abonos += m.importe
      totales.cantidadAbonos += 1
    } else {
      totales.cargos += -m.importe
      totales.cantidadCargos += 1
    }
    totales.cantidad += 1
  }

  totales.neto = totales.abonos - totales.cargos
  return totales
}

/**
 * Convierte movimientos de banco en "conceptos" de gráfico (ingresos/gastos
 * por fecha de emisión), excluyendo los conciliados (para no duplicar cifras)
 * y las transferencias entre cuentas propias (no son ingreso ni gasto).
 */
export function movimientosComoConceptos(movimientos: MovimientoBancoDashboard[]): ConceptoGrafico[] {
  return movimientos
    .filter(m => !m.conciliado && m.categoria !== 'transferencia')
    .map(m => ({
      tipo: m.importe >= 0 ? ('ingreso' as const) : ('gasto' as const),
      total: Math.abs(m.importe),
      // parte de fecha pura: evita el desfase de zona horaria del Date completo
      fechaEmision: m.fecha.slice(0, 10),
    }))
}
