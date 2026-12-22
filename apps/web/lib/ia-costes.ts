// ============================================================
// COSTE EN EUROS POR PROVEEDOR (#z4)
//
// Los tokens de salida los reporta el proveedor (leerSSE →
// MetricaIA.tokens). El precio de cada slot se pone en la env
// `IA_<SLOT>_PRECIO_EUR_MILLON` (€ por millón de tokens); si no
// está, el coste sale0 — nunca se inventa un precio.
//
// Solo lo consume el panel del admin: un usuario normal no ve nada.
// ============================================================

import type { ResumenSlotIA } from '@/lib/ia-metricas'

export interface CosteSlotIA {
  slot: string
  llamadas: number
  /** Tokens de salida acumulados en el rango (0 si el proveedor no los da) */
  tokens: number
  /** € por millón de tokens (env,0 = sin precio configurado) */
  precioEurMillon: number
  /** Coste real del rango en € */
  costeEur: number
  /** Extrapolación a30 días (€/mes) para poder comparar con la cuota */
  mesEur: number
}

/**
 * Precio del slot desde `IA_<SLOT>_PRECIO_EUR_MILLON` (p. ej.
 * `IA_PAGA_PRECIO_EUR_MILLON=2`). Devuelve0 si falta o no es un número
 * positivo: mejor no calcular nada que calcular mal.
 */
export function precioSlot(slot: string): number {
  const clave = `IA_${slot.toUpperCase()}_PRECIO_EUR_MILLON`
  const valor = Number(process.env[clave])
  return Number.isFinite(valor) && valor > 0 ? valor : 0
}

function redondear(x: number): number {
  return Math.round(x * 10_000) / 10_000
}

/**
 * Coste por slot para el rango (días) que esté mirando el panel.
 * Ordena de más caro a menos caro (con0 al final) para que lo
 * interesante aparezca arriba.
 */
export function calcularCostes(
  resumenes: ResumenSlotIA[],
  dias = 7
): CosteSlotIA[] {
  const factorMes = dias > 0 ? 30 / dias : 0
  return resumenes
    .map(r => {
      const precio = precioSlot(r.slot)
      const coste = (r.tokens / 1_000_000) * precio
      return {
        slot: r.slot,
        llamadas: r.llamadas,
        tokens: r.tokens,
        precioEurMillon: precio,
        costeEur: redondear(coste),
        mesEur: redondear(coste * factorMes),
      }
    })
    .sort((a, b) => b.costeEur - a.costeEur || a.slot.localeCompare(b.slot))
}

/** Suma de los costes del rango (para el total de la tarjeta). */
export function costeTotal(costes: CosteSlotIA[]): { costeEur: number; mesEur: number } {
  return {
    costeEur: redondear(costes.reduce((s, c) => s + c.costeEur, 0)),
    mesEur: redondear(costes.reduce((s, c) => s + c.mesEur, 0)),
  }
}

/** € con formato español (0,0123 €). */
export function formatoEuro(valor: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: valor !== 0 && Math.abs(valor) < 0.01 ? 4 : 2,
  }).format(valor)
}
