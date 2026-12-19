// ============================================================
// CUENTAS BANCARIAS PROPIAS (guardadas en perfiles.cuentasBancarias)
//
// Sirven para que las transferencias ENTRE cuentAS del usuario no se
// cuenten como ingreso ni como gasto en el dashboard ni en los totales
// del banco (ver packages/utils/src/banco/cuentas-propias.ts).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'
import { type CuentaPropia, normalizarCuenta } from '@mantigestor/utils'

/** Lee las cuentas propias del perfil; nunca lanza (devuelve []). */
export async function leerCuentasPropias(
  supabase: SupabaseClient,
  perfilId: string
): Promise<CuentaPropia[]> {
  try {
    const { data, error } = await supabase
      .from('perfiles')
      .select('cuentasBancarias')
      .eq('id', perfilId)
      .maybeSingle()
    if (error || !data?.cuentasBancarias) return []
    const json: unknown = JSON.parse(String(data.cuentasBancarias))
    if (!Array.isArray(json)) return []
    return json
      .filter((c): c is CuentaPropia =>
        Boolean(c) && typeof c === 'object' && typeof (c as CuentaPropia).iban === 'string'
      )
      .map(c => ({
        iban: normalizarCuenta(c.iban),
        ...(typeof c.nombre === 'string' && c.nombre ? { nombre: c.nombre.slice(0, 60) } : {}),
      }))
      .filter(c => c.iban.length >= 6)
  } catch {
    return []
  }
}

/**
 * Cargador tolerante para rutas: si no hay sesión/perfil o la tabla no
 * existe todavía, devuelve [] y la clasificación sigue siendo la de siempre.
 */
export async function cuentasDelRequest(
  crearCliente: () => SupabaseClient,
  perfilId: string | null
): Promise<CuentaPropia[]> {
  if (!perfilId) return []
  try {
    return await leerCuentasPropias(crearCliente(), perfilId)
  } catch {
    return []
  }
}
