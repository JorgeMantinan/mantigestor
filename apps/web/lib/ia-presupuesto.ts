// ============================================================
// PRESUPUESTO DE IA POR PERFIL (#20)
//
// Límite mensual de llamadas al asistente, configurable por despliegue con
// `IA_LIMITE_MES` (0 o vacío = sin límite). Es un corte ELEGANTE: el chat
// responde con un mensaje claro en vez de fallar a mitad de la factura.
// ============================================================

/** Límite mensual de llamadas por perfil (0 = sin límite) */
export function limiteMensualIA(): number {
  const valor = Number(process.env.IA_LIMITE_MES)
  return Number.isFinite(valor) && valor > 0 ? Math.trunc(valor) : 0
}

export interface UsoIA {
  usados: number
  /** 0 = sin límite configurado */
  limite: number
  /** null cuando no hay límite */
  restantes: number | null
}

/** Estado del consumo del mes para el usuario (se expone en /api/ia/estado) */
export function usoMensualIA(usados: number): UsoIA {
  const limite = limiteMensualIA()
  return {
    usados,
    limite,
    restantes: limite > 0 ? Math.max(0, limite - usados) : null,
  }
}

/** ¿Se ha agotado el presupuesto del mes? */
export function alcanzaLimiteIA(usados: number): boolean {
  const limite = limiteMensualIA()
  return limite > 0 && usados >= limite
}

/** Mensaje de corte (siempre en español, como el resto de errores de la API) */
export function mensajeLimiteIA(usados: number): string {
  const { limite } = usoMensualIA(usados)
  return `Has alcanzado el límite mensual del asistente (${limite} preguntas/mes). Se restablece el día1 del próximo mes.`
}

/** Inicio del mes en curso (UTC) en ISO, para contar el consumo */
export function inicioDelMes(fecha = new Date()): string {
  return new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), 1)).toISOString()
}
