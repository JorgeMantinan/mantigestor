// ============================================================
// ERRORES DE LA APP (#z1)
//
// Dos fuentes hacia la misma tabla `app_errores`:
// · el SERVIDOR: serverError() los registra con service_role (perfilId null);
// · el CLIENTE: fronteras de error y fallos del chat llaman a
//   reportarErrorCliente() → POST /api/errores (con la sesión real).
//
// Sin stacks ni datos de usuario: solo ruta, mensaje truncado y contexto.
// Throttle en memoria para que un error en bucle no llene la tabla.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

export interface DatoError {
  ruta: string
  mensaje: string
  contexto: 'client' | 'server'
  perfilId?: string | null
}

/** Un registro como mínimo cada30 s por mensaje (evita spam en bucle) */
const ULTIMO_REGISTRO: { clave: string; cuando: number } = { clave: '', cuando: 0 }
const THROTTLE_MS = 30_000

function limpiar(texto: string, max: number): string {
  return texto.replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Inserta en `app_errores`. Nunca lanza: el diagnóstico no puede romper nada. */
async function insertar(dato: DatoError): Promise<void> {
  const clave = `${dato.contexto}|${dato.ruta}|${dato.mensaje}`
  const ahora = Date.now()
  if (clave === ULTIMO_REGISTRO.clave && ahora - ULTIMO_REGISTRO.cuando < THROTTLE_MS) return
  ULTIMO_REGISTRO.clave = clave
  ULTIMO_REGISTRO.cuando = ahora

  try {
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const admin = createAdminClient()
    const { error } = await admin.from('app_errores').insert({
      id: crypto.randomUUID(),
      perfilId: dato.perfilId ?? null,
      ruta: limpiar(dato.ruta, 200) || 'desconocida',
      mensaje: limpiar(dato.mensaje, 500) || 'error sin mensaje',
      contexto: dato.contexto,
    })
    if (error) console.error('[errores] no se pudo guardar:', error.message)
  } catch {
    // sin service role (dev local) o tabla no creada: solo queda el log
  }
}

/**
 * Lo llama `serverError()` (contexto 'server', sin perfil). Fire-and-forget.
 * En test no toca la BD.
 */
export function registrarErrorServidor(mensaje: string): void {
  if (process.env.NODE_ENV === 'test') return
  void insertar({ ruta: 'api', mensaje, contexto: 'server' })
}

/**
 * Lo llama el navegador (fronteras de error, fallos del chat).
 * Mejor esfuerzo: si no hay sesión, la petición hace401 y se ignora.
 */
export function reportarErrorCliente(ruta: string, error: unknown): void {
  if (typeof window === 'undefined') return
  try {
    const mensaje = error instanceof Error ? error.message : String(error)
    void fetch('/api/errores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ruta, mensaje, contexto: 'client' }),
      keepalive: true,
    }).catch(() => undefined)
  } catch { /* silencioso */ }
}

/** Últimos errores para el panel admin (service_role). */
export async function ultimosErrores(
  admin: SupabaseClient,
  limite = 20
): Promise<{ ruta: string; mensaje: string; contexto: string; creadoEn: string }[]> {
  try {
    const { data, error } = await admin
      .from('app_errores')
      .select('ruta, mensaje, contexto, creadoEn')
      .order('creadoEn', { ascending: false })
      .limit(limite)
    if (error) throw error
    return (data ?? []).map(e => ({
      ruta: String(e.ruta),
      mensaje: String(e.mensaje),
      contexto: String(e.contexto),
      creadoEn: String(e.creadoEn),
    }))
  } catch (e) {
    console.error('[errores] lectura:', e instanceof Error ? e.message : typeof e)
    return []
  }
}
