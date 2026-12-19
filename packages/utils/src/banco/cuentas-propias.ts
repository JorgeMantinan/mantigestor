// ============================================================
// CUENTAS PROPIAS DEL USUARIO
//
// Idea: si el usuario declara sus propias cuentas bancarias, una
// transferencia ENTRE ESAS CUENTAS no es un ingreso ni un gasto: es el
// mismo dinero moviéndose. Sin esto, los KPIs del dashboard y los totales
// del banco los contaban dos veces (una vez negativo y otra positivo).
//
// Regla de detención (conservadora a propósito, para no marcar de más):
//   1. El concepto menciona AL MENOS UNA de las cuentas propias, y
//   2. el concepto parece una transferencia (transferencia, traspaso…),
//   O bien el concepto menciona DOS cuentas propias distintas.
// ============================================================

export interface CuentaPropia {
  /** IBAN o número de cuenta del usuario (se normaliza al comparar) */
  iban: string
  /** Nombre opcional ("Cuenta corriente", "Ahorro"…) */
  nombre?: string
}

/** Palabras que delatan un movimiento de fondos entre cuentas */
const PALABRAS_TRANSFERENCIA = /\b(transfer|traspas|entre cuentas|cuenta propia|reubicaci|movimiento interno|propio a|a propia)\w*/i

/**
 * Versión comparable de una cuenta: mayúsculas y sin espacios, guiones
 * ni puntos (los IBAN de los CSV vienen "ES91 2100 0418 …").
 */
export function normalizarCuenta(valor: string): string {
  return valor.toUpperCase().replace(/[\s\-._]/g, '')
}

/** Extrae las cuentas propias mencionadas en un texto (ya normalizadas) */
export function cuentasMencionadas(texto: string, cuentas: CuentaPropia[]): string[] {
  const compacto = normalizarCuenta(texto)
  return cuentas
    .map(c => normalizarCuenta(c.iban))
    .filter(ib => ib.length >= 8 && compacto.includes(ib))
}

/**
 * ¿Este movimiento es una transferencia entre cuentas del propio usuario?
 * Devuelve false si no hay cuentas declaradas o el concepto no encaja.
 */
export function esTransferenciaPropia(concepto: string, cuentas: CuentaPropia[]): boolean {
  if (!concepto || cuentas.length === 0) return false

  const mencionadas = cuentasMencionadas(concepto, cuentas)
  if (mencionadas.length === 0) return false

  // Dos cuentas propias distintas en el mismo concepto → interno, seguro
  const distintas = new Set(mencionadas)
  if (distintas.size >= 2) return true

  // Una sola cuenta propia: hace falta que además parezca transferencia
  return PALABRAS_TRANSFERENCIA.test(concepto)
}

/**
 * Clasifica un movimiento de extracto teniendo en cuenta las cuentas propias.
 * Mantiene el ingreso/gasto original y solo lo cambia a 'transferencia'.
 */
export function clasificarMovimiento(
  importe: number,
  concepto: string,
  cuentas: CuentaPropia[]
): 'ingreso' | 'gasto' | 'transferencia' {
  if (esTransferenciaPropia(concepto, cuentas)) return 'transferencia'
  return importe >= 0 ? 'ingreso' : 'gasto'
}
