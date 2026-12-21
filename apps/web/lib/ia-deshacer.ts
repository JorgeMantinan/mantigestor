// ============================================================
// DESHACER ACCIONES DEL ASISTENTE (#x)
//
// Cada acción ejecutada tras la confirmación del usuario queda registrada
// en `ia_acciones` (auditoría). Aquí está la INVERSA de cada una, siempre
// filtrada por perfilId (nunca se toca un recurso ajeno).
//
// No deshacible: `enviar_factura_email` (el correo ya ha salido).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

export interface AccionGrabada {
  id: string
  herramienta: string
  argumentos: Record<string, unknown>
  resultado: Record<string, unknown>
}

/** Herramientas cuyo efecto se puede revertir */
const DESHACIBLES = new Set([
  'crear_recordatorio',
  'crear_factura',
  'marcar_factura_pagada',
  'conciliar_movimiento',
  'crear_pago_recurrente',
  'gestionar_preferencia',
  'generar_modelo',
])

export function esDeshacible(herramienta: string): boolean {
  return DESHACIBLES.has(herramienta)
}

/** Forma conocida del `resultado` guardado (según la herramienta) */
interface ResultadoAccion {
  id?: string
  factura?: { id?: string }
  estadoAnterior?: string
  movimientoId?: string
  anterior?: { conciliado?: boolean; facturaId?: string | null }
  recurrente?: { id?: string }
  antes?: unknown[]
}

export interface ResultadoDeshacer {
  ok: boolean
  mensaje: string
}

/**
 * Ejecuta la inversa de una acción registrada. Nunca lanza: devuelve
 * `{ ok: false, motivo }` y la ruta lo traduce a un error claro.
 */
export async function deshacerAccion(
  supabase: SupabaseClient,
  perfilId: string,
  accion: AccionGrabada
): Promise<ResultadoDeshacer> {
  const r = accion.resultado as ResultadoAccion

  if (!esDeshacible(accion.herramienta)) {
    return { ok: false, mensaje: 'Esta acción no se puede deshacer (por ejemplo, un email ya enviado)' }
  }

  try {
    switch (accion.herramienta) {
      case 'crear_recordatorio': {
        if (!r.id) return { ok: false, mensaje: 'No tengo el id de la notificación' }
        const { error } = await supabase
          .from('notificaciones')
          .delete()
          .eq('id', r.id)
          .eq('perfilId', perfilId)
        if (error) return { ok: false, mensaje: error.message }
        return { ok: true, mensaje: 'Recordatorio eliminado' }
      }

      case 'crear_factura': {
        const id = r.factura?.id
        if (!id) return { ok: false, mensaje: 'No tengo el id de la factura' }
        const { error } = await supabase
          .from('facturas')
          .delete()
          .eq('id', id)
          .eq('perfilId', perfilId)
        if (error) return { ok: false, mensaje: error.message }
        return { ok: true, mensaje: 'Factura eliminada' }
      }

      case 'marcar_factura_pagada': {
        const id = r.factura?.id
        const estado = r.estadoAnterior ?? 'pendiente'
        if (!id) return { ok: false, mensaje: 'No tengo el id de la factura' }
        const { error } = await supabase
          .from('facturas')
          .update({ estado })
          .eq('id', id)
          .eq('perfilId', perfilId)
        if (error) return { ok: false, mensaje: error.message }
        return { ok: true, mensaje: `Factura devuelta al estado «${estado}»` }
      }

      case 'conciliar_movimiento': {
        const id = r.movimientoId
        if (!id) return { ok: false, mensaje: 'No tengo el id del movimiento' }
        const anterior = r.anterior ?? { conciliado: false, facturaId: null }
        const { error } = await supabase
          .from('movimientos_banco')
          .update({
            conciliado: Boolean(anterior.conciliado),
            facturaId: anterior.facturaId ?? null,
          })
          .eq('id', id)
          .eq('perfilId', perfilId)
        if (error) return { ok: false, mensaje: error.message }
        return { ok: true, mensaje: 'Movimiento devuelto a su estado anterior' }
      }

      case 'crear_pago_recurrente': {
        const id = r.recurrente?.id
        if (!id) return { ok: false, mensaje: 'No tengo el id del pago recurrente' }
        const { error } = await supabase
          .from('facturas_recurrentes')
          .delete()
          .eq('id', id)
          .eq('perfilId', perfilId)
        if (error) return { ok: false, mensaje: error.message }
        return { ok: true, mensaje: 'Pago recurrente eliminado' }
      }

      case 'gestionar_preferencia': {
        const antes = Array.isArray(r.antes)
          ? r.antes.filter((x): x is string => typeof x === 'string')
          : []
        const { error } = await supabase
          .from('perfiles')
          .update({
            chatPreferencias: antes.length > 0 ? JSON.stringify(antes) : null,
            updatedAt: new Date().toISOString(),
          })
          .eq('id', perfilId)
        if (error) return { ok: false, mensaje: error.message }
        return { ok: true, mensaje: `Preferencias devueltas a su estado anterior (${antes.length})` }
      }

      case 'generar_modelo': {
        const anyo = Number(accion.argumentos.anyo)
        const trimestre = Number(accion.argumentos.trimestre)
        if (!Number.isFinite(anyo) || !Number.isFinite(trimestre)) {
          return { ok: false, mensaje: 'No tengo el periodo de los modelos' }
        }
        const { data, error } = await supabase
          .from('modelos_generados')
          .delete()
          .eq('perfilId', perfilId)
          .eq('anyo', anyo)
          .eq('trimestre', trimestre)
          .select('id')
        if (error) return { ok: false, mensaje: error.message }
        return { ok: true, mensaje: `Modelos del T${trimestre} de ${anyo} eliminados (${data?.length ?? 0})` }
      }

      default:
        return { ok: false, mensaje: 'Acción no soportada' }
    }
  } catch (e) {
    return { ok: false, mensaje: e instanceof Error ? e.message : 'Error inesperado al deshacer' }
  }
}
