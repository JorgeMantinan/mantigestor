// ============================================================
// AVISO DE UMBRAL DE IVA (#d)
//
// Por qué sirve: el IVA que recaudas NO es tuyo — es dinero de Hacienda que
// guardas hasta el día20/30. Si lo gastas, cuando toque presentar el303 no
// tendrás con qué pagar. Este aviso te dice a tiempo CUántO tienes que
// apartar del trimestre en curso, y salta una sola vez por trimestre.
//
// · Umbral configurable con `IVA_AVISO_EUR` (euros; por defecto500).
// · La fórmula es la MISMA que usa el asistente para "IVA del trimestre":
//   ingresos (base × IVA%) − gastos (base × IVA%), en el trimestre en curso.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

/** Umbral en EUROS (env `IVA_AVISO_EUR`; por defecto500) */
export function umbralIVA(): number {
  const valor = Number(process.env.IVA_AVISO_EUR)
  return Number.isFinite(valor) && valor > 0 ? Math.trunc(valor) : 500
}

export interface FacturaIVA {
  tipo: string
  /** céntimos */
  baseImponible: number
  /** % de IVA (0,4,10,21…) */
  iva: number
  fechaEmision: string
}

export interface ResumenIVATrimestre {
  /** "T1 2026" — sirve también como clave para no avisar dos veces */
  etiqueta: string
  /** euros a ingresar (IVA recaudado) */
  ingresar: number
  /** euros soportados (deducibles) */
  soportado: number
  /** euros que hay que ingresar − los que puedes descontar */
  neto: number
}

/**
 * IVA neto del trimestre en curso (en EUROS, redondeado).
 * Igual que el resumen del asistente: solo cuenta facturas del trimestre.
 */
export function netoIVATrimestre(facturas: FacturaIVA[], ahora = new Date()): ResumenIVATrimestre {
  const inicioMes = Math.floor(ahora.getUTCMonth() / 3) * 3
  const inicio = Date.UTC(ahora.getUTCFullYear(), inicioMes, 1)
  const fin = Date.UTC(ahora.getUTCFullYear(), inicioMes + 3, 1)
  const trimestre = inicioMes / 3 + 1

  const ivaDe = (f: FacturaIVA) => Math.round(f.baseImponible * ((f.iva ?? 0) / 100))
  let ingresar = 0
  let soportado = 0

  for (const f of facturas) {
    const t = Date.parse(f.fechaEmision)
    if (!Number.isFinite(t) || t < inicio || t >= fin) continue
    if (f.tipo === 'ingreso') ingresar += ivaDe(f)
    else if (f.tipo === 'gasto') soportado += ivaDe(f)
  }

  const euros = (centimos: number) => Math.round(centimos / 100)
  return {
    etiqueta: `T${trimestre} ${ahora.getUTCFullYear()}`,
    ingresar: euros(ingresar),
    soportado: euros(soportado),
    neto: euros(ingresar) - euros(soportado),
  }
}

/** Texto del aviso (notificación in-app y email) */
export function contenidoAvisoIVA(resumen: ResumenIVATrimestre, umbral: number): string {
  return `IVA del ${resumen.etiqueta}: ${resumen.neto.toLocaleString('es-ES')} € a ingresar (umbral ${umbral.toLocaleString('es-ES')} €) — aparta ese dinero antes de presentar el modelo`
}

/** ¿Hay que avisar de este trimestre? (umbral superado) */
export function hayQueAvisarIVA(resumen: ResumenIVATrimestre, umbral: number): boolean {
  return resumen.neto >= umbral
}

/**
 * ¿Ya se avisó de este trimestre? (evita una notificación diaria)
 * Se busca por la etiqueta "T1 2026" en el contenido del tipo `iva_umbral`.
 */
export async function yaAvisadoIVA(
  supabase: SupabaseClient,
  perfilId: string,
  etiqueta: string
): Promise<boolean> {
  try {
    const { count, error } = await supabase
      .from('notificaciones')
      .select('id', { count: 'exact', head: true })
      .eq('perfilId', perfilId)
      .eq('tipo', 'iva_umbral')
      .ilike('contenido', `%${etiqueta}%`)
      .limit(1)
    if (error) throw error
    return (count ?? 0) > 0
  } catch {
    // Si no se puede consultar, mejor no avisar dos veces que avisar a diario
    return true
  }
}
