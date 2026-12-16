import type { LineaTicket } from './ocr'

// ============================================================
// MONTAJE DE LOS DATOS DE UN TICKET a partir de la respuesta de /api/ocr-image
// Reglas de negocio (verificadas con tickets reales):
//  - Lo que pagó el cliente manda: si hay bonos/descuentos, el total es lo
//    pagado y el precio de venta se guarda como descuento (ticket1:
//    precio57,75 − bonos20 → total37,75).
//  - Sin base leída, se deriva del total y el IVA (21% si no se conoce).
//  - Si el IVA es de tipo mixto (tabla con4/10/21), se refleja el % efectivo.
//  - Si no se lee algo, se avisa en vez de rellenar a ciegas.
// ============================================================

export interface TicketData {
  fecha: string
  concepto: string
  baseImponible: number
  iva: number
  ivaPorcentaje: number
  total: number
  /** Precio de venta antes de descuentos/bonos (si lo había) */
  precioTotal: number | null
  /** % de descuento aplicado (bonos, promociones) */
  descuentoPorcentaje: number
  proveedor: string
  /** Importe pagado real si el ticket lo indica aparte */
  importePagado: number | null
  /** Desglose de artículos: ORIENTATIVO (OCR), el usuario lo revisa */
  lineas: LineaTicket[]
}

export interface RespuestaOCR {
  numero?: string | null
  emisorReceptor?: string | null
  nifContraparte?: string | null
  fechaEmision?: string | null
  baseImponible?: number | null
  iva?: number | null
  total?: number | null
  importePagado?: number | null
  lineas?: LineaTicket[]
  fuente?: 'ocr' | 'ia'
}

export interface MontajeTicket {
  datos: TicketData
  /** Cadena vacía = todo leído; si no, qué falta revisar */
  aviso: string
  fuente: 'ocr' | 'ia'
}

const esNumeroPositivo = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

export function montarDatosTicket(data: RespuestaOCR): MontajeTicket {
  const leidoBase = esNumeroPositivo(data.baseImponible) ? data.baseImponible : 0
  const precioTotal = esNumeroPositivo(data.total) ? data.total : null
  const pagadoCrudo = esNumeroPositivo(data.importePagado) ? data.importePagado : null
  // El "efectivo entregado" NO es "lo pagado": si el importe pagado es MAYOR
  // que el precio total, es dinero entregado al cajero con cambio (ticket5:
  // total255,08 con300 de efectivo y44,92 de vuelto) → no manda sobre el total.
  const pagado = pagadoCrudo !== null && (precioTotal === null || pagadoCrudo <= precioTotal)
    ? pagadoCrudo
    : null

  // Lo que pagó el cliente manda (tickets con bonos/descuentos)
  const total = pagado ?? precioTotal ?? 0
  const descuentoPorcentaje = precioTotal !== null && pagado !== null && precioTotal > pagado
    ? Math.round(((precioTotal - pagado) / precioTotal) * 10000) / 100
    : 0

  const pctLeido = typeof data.iva === 'number' && [0, 4, 10, 21].includes(data.iva) ? data.iva : null
  const base = leidoBase > 0
    ? leidoBase
    : total > 0 ? Math.round((total / (1 + (pctLeido ?? 21) / 100)) * 100) / 100 : 0
  const iva = Math.round((total - base) * 100) / 100

  let ivaPorcentaje: number
  if (pctLeido !== null) {
    ivaPorcentaje = pctLeido
  } else if (base > 0 && total > base) {
    ivaPorcentaje = Math.min(30, Math.round(((total - base) / base) * 100))
  } else {
    ivaPorcentaje = 21
  }

  const fechaLeida = typeof data.fechaEmision === 'string' && data.fechaEmision.length > 0
  const importeLeido = total > 0 || base > 0
  const proveedorLeido = typeof data.emisorReceptor === 'string' && data.emisorReceptor.length > 0

  const datos: TicketData = {
    // Si no se leyó la fecha no la rellenamos con hoy sin más: se avisa
    fecha: fechaLeida ? (data.fechaEmision as string) : new Date().toISOString().slice(0, 10),
    concepto: proveedorLeido ? (data.emisorReceptor as string) : (data.numero || 'Ticket'),
    baseImponible: base,
    iva,
    ivaPorcentaje,
    total,
    precioTotal,
    descuentoPorcentaje,
    proveedor: proveedorLeido ? (data.emisorReceptor as string) : '',
    importePagado: pagado,
    lineas: Array.isArray(data.lineas) ? data.lineas : [],
  }

  const avisos: string[] = []
  if (!fechaLeida && !importeLeido && !proveedorLeido) {
    avisos.push('No se ha podido leer ningún dato del ticket. Prueba con una foto más nítida, encuadrada y recta, o rellena los datos a mano.')
  } else {
    if (!fechaLeida) avisos.push('No se ha leído la fecha: revísala antes de guardar.')
    if (!importeLeido) avisos.push('No se ha leído el importe: revísalo antes de guardar.')
    if (!proveedorLeido) avisos.push('No se ha leído el proveedor: escríbelo antes de guardar.')
  }

  return { datos, aviso: avisos.join(' '), fuente: data.fuente === 'ia' ? 'ia' : 'ocr' }
}
