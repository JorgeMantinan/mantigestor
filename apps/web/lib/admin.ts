// ============================================================
// ADMINISTRADOR DE LA WEB
//
// El "estado de la IA" (métricas por slot, cadena configurada y
// valoraciones de todos los perfiles) es un panel SOLO para el
// administrador: los correos viven en la env `ADMIN_CORREOS`
// (separados por coma), nunca en el código ni en el cliente —
// desde el navegador solo sale el booleano `admin`.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

/** ¿Es este correo administrador? (env `ADMIN_CORREOS`, coma-separated) */
export function esAdmin(email: string | null | undefined): boolean {
  if (!email) return false
  const lista = (process.env.ADMIN_CORREOS ?? '')
    .split(',')
    .map(x => x.trim().toLowerCase())
    .filter(Boolean)
  if (lista.length === 0) return false
  return lista.includes(email.trim().toLowerCase())
}

export interface FilaChat {
  rol: string
  contenido: string
  feedback?: string | null
  creadoEn: string
  perfilId?: string
}

export interface ValoracionReciente {
  valor: 'util' | 'no_util'
  /** Pregunta del usuario que provocó la respuesta */
  pregunta: string
  /** Respuesta valorada (recortada) */
  respuesta: string
  cuando: string
  /** Solo las8 primeras letras del perfil (no se exponen ids completos) */
  perfil: string
}

/**
 * Empareja cada respuesta valorada con la pregunta que la provocó.
 * `filas` viene en orden DESC (lo más reciente primero): al encontrar una
 * respuesta con feedback, la pregunta es el primer mensaje `user` que se
 * encuentre DESPUÉS (más antiguo). Pura y testeable.
 */
export function emparejarValoraciones(filas: FilaChat[], limite = 20): ValoracionReciente[] {
  const salida: ValoracionReciente[] = []

  for (let i = 0; i < filas.length && salida.length < limite; i++) {
    const fila = filas[i]
    if (!fila || fila.rol !== 'assistant' || (fila.feedback !== 'util' && fila.feedback !== 'no_util')) continue

    let pregunta = ''
    for (let j = i + 1; j < filas.length; j++) {
      if (filas[j]?.rol === 'user') {
        pregunta = String(filas[j]?.contenido ?? '')
        break
      }
    }

    salida.push({
      valor: fila.feedback,
      pregunta: pregunta.replace(/\s+/g, ' ').trim().slice(0, 200),
      respuesta: String(fila.contenido ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
      cuando: fila.creadoEn,
      perfil: (fila.perfilId ?? '').slice(0, 8),
    })
  }

  return salida
}

/**
 * Últimas valoraciones de TODOS los perfiles (solo admin): sirve para ver
 * qué preguntas fallan y afinar el prompt. Se traen las últimas200 filas
 * para poder emparejar pregunta+respuesta en una sola consulta.
 */
export async function ultimasValoraciones(
  admin: SupabaseClient,
  limite = 20
): Promise<ValoracionReciente[]> {
  try {
    const { data, error } = await admin
      .from('chat_historial')
      .select('rol, contenido, feedback, creadoEn, perfilId')
      .order('creadoEn', { ascending: false })
      .limit(200)
    if (error) throw error
    return emparejarValoraciones((data ?? []) as FilaChat[], limite)
  } catch (e) {
    console.error('IA valoraciones:', e instanceof Error ? e.message : typeof e)
    return []
  }
}
