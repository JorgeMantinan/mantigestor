// ============================================================
// TEXTOS DE AVISO DE VENCIMIENTO (#q)
// Compartidos entre la notificación in-app, el email y el push del cron
// `recordatorios-facturas`. Puro y testeable.
// ============================================================

export interface AvisoVencimiento {
  /** 'ingreso' (te deben) o 'gasto' (debes) */
  tipo: string
  numero: string
  emisorReceptor: string
  /** céntimos */
  total: number
  fechaVencimiento: string
  /** días hasta el vencimiento; NEGATIVO = vencida */
  diffDias: number
}

const importe = (centimos: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(centimos / 100)

/** "VENCIDA hace3 días" | "vence HOY" | "vence MAÑANA" | "vence en5 días" */
export function cuandoVence(diffDias: number): string {
  if (diffDias < 0) return `VENCIDA hace${Math.abs(diffDias)} días`
  if (diffDias === 0) return 'vence HOY'
  if (diffDias === 1) return 'vence MAÑANA'
  return `vence en${diffDias} días`
}

/**
 * Texto legible de la notificación (antes se guardaba el uuid y el dropdown
 * de notificaciones lo mostraba tal cual).
 * Ej: "Factura 2026/15 — ACME SL — 121,00 € — vence HOY (19 diciembre)"
 */
export function etiquetaVencimiento(f: AvisoVencimiento): string {
  const fecha = new Date(f.fechaVencimiento).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
  const concepto = f.tipo === 'gasto' ? 'Gasto' : 'Factura'
  return `${concepto} ${f.numero} — ${f.emisorReceptor} — ${importe(f.total)} — ${cuandoVence(f.diffDias)} (${fecha})`
}
