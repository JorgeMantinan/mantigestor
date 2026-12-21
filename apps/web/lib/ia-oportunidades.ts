// ============================================================
// PROPUESTAS PROACTIVAS DEL ASISTENTE (#k)
//
// El asistente no solo contesta: detecta situaciones ABiertas del usuario
// (movimientos sin conciliar, facturas vencidas, cobros por venir) y las
// inyecta en el prompt para que las proponga. Él nunca ejecuta nada: si
// propone una acción, pasa por el flujo normal de confirmación.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'
import { detectarDuplicados } from '@mantigestor/utils'

export interface DatosOportunidades {
  /** movimientos del extracto todavía sin vincular a una factura */
  movimientosSinConciliar: number
  /** facturas pendientes cuyo vencimiento ya pasó (EUROS) */
  vencidas: { cantidad: number; totalEuros: number }
  /** facturas pendientes que vencen en los próximos7 días (EUROS) */
  porVencer: { cantidad: number; totalEuros: number }
  /** pares de facturas con pinta de estar duplicadas (#v) */
  duplicados: number
}

/**
 * Texto para el prompt (puro): una viñeta por situación abierta.
 * Si no hay nada, devuelve cadena vacía y el prompt no cambia.
 * Ojo: `totalEuros` ya viene en euros (no hay que dividirlo otra vez).
 */
export function redactarOportunidades(datos: DatosOportunidades): string {
  const lineas: string[] = []

  if (datos.movimientosSinConciliar > 0) {
    lineas.push(
      `- Tienes ${datos.movimientosSinConciliar} movimientos de banco SIN CONCILIAR (puedes vincularlos a facturas con la herramienta conciliar_movimiento).`
    )
  }
  if (datos.vencidas.cantidad > 0) {
    lineas.push(
      `- Tienes ${datos.vencidas.cantidad} facturas VENCIDAS por ${datos.vencidas.totalEuros} € (cobrar o pagar tarde puede tener recargos).`
    )
  }
  if (datos.porVencer.cantidad > 0) {
    lineas.push(
      `- Tienes ${datos.porVencer.cantidad} facturas que VENCEN ESTA SEMANA por ${datos.porVencer.totalEuros} €.`
    )
  }
  if (datos.duplicados > 0) {
    lineas.push(
      `- Detectas ${datos.duplicados} posible(s) FACTURA(S) DUPLICADA(S) (misma contraparte e importe). Revisa con consultar_duplicados y ofrece ayudar a eliminar la repetida (indica que borrar una factura es una acción que el usuario debe confirmar).`
    )
  }

  return lineas.join('\n')
}

/**
 * Lee las situaciones abiertas del perfil (3 consultas de conteo, baratas).
 * Cualquier fallo devuelve todo a0: el prompt sigue funcionando sin avisos.
 */
export async function detectarOportunidades(
  supabase: SupabaseClient,
  perfilId: string
): Promise<DatosOportunidades> {
  const vacio: DatosOportunidades = {
    movimientosSinConciliar: 0,
    vencidas: { cantidad: 0, totalEuros: 0 },
    porVencer: { cantidad: 0, totalEuros: 0 },
    duplicados: 0,
  }

  try {
    const hoy = new Date().toISOString().slice(0, 10)
    const enUnaSemana = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

    const [sinConciliar, vencidas, porVencer, facturas] = await Promise.all([
      supabase.from('movimientos_banco')
        .select('id', { count: 'exact', head: true })
        .eq('perfilId', perfilId)
        .eq('conciliado', false),
      supabase.from('facturas')
        .select('total', { count: 'exact' })
        .eq('perfilId', perfilId)
        .eq('estado', 'pendiente')
        .not('fechaVencimiento', 'is', null)
        .lt('fechaVencimiento', hoy)
        .limit(500),
      supabase.from('facturas')
        .select('total', { count: 'exact' })
        .eq('perfilId', perfilId)
        .eq('estado', 'pendiente')
        .not('fechaVencimiento', 'is', null)
        .gte('fechaVencimiento', hoy)
        .lte('fechaVencimiento', enUnaSemana)
        .limit(500),
      // Duplicados (#v): misma contraparte + mismo importe + fecha cercana
      supabase.from('facturas')
        .select('id, numero, emisorReceptor, total, fechaEmision')
        .eq('perfilId', perfilId)
        .gte('fechaEmision', `${new Date().getFullYear() - 1}-01-01`)
        .order('fechaEmision', { ascending: false })
        .limit(500),
    ])

    const totalDe = (r: { data: { total: number }[] | null }) =>
      Math.round((r.data ?? []).reduce((s, f) => s + f.total, 0) / 100) // céntimos → euros

    return {
      movimientosSinConciliar: sinConciliar.count ?? 0,
      vencidas: { cantidad: vencidas.count ?? 0, totalEuros: totalDe(vencidas) },
      porVencer: { cantidad: porVencer.count ?? 0, totalEuros: totalDe(porVencer) },
      duplicados: detectarDuplicados(
        (facturas.data ?? []).map(f => ({
          id: String(f.id),
          numero: String(f.numero),
          emisorReceptor: String(f.emisorReceptor),
          total: Number(f.total),
          fechaEmision: String(f.fechaEmision),
        }))
      ).length,
    }
  } catch {
    return vacio
  }
}
