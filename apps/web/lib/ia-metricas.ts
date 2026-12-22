// ============================================================
// MÉTRICAS DE LA CADENA DE IA
//
// Doble destino:
// 1. Anillo en memoria (globalThis): lo último, para el panel en vivo.
// 2. Tabla `ia_metricas` (histórico persistente, RLS de service_role):
//    sobrevive a despliegues e instancias → el panel del admin puede
//    mirar los últimos días de verdad.
//
// Además se vuelca una línea estructurada `[ia] …` a Vercel Logs para
// buscarla con grep. Nada de claves ni cuerpos de respuesta: solo slot,
// modo, tiempo, trozos y código de error.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

export interface MetricaIA {
  slot: string
  /** 'stream' (chat) o 'json' (OCR, FAQ…) */
  modo: 'stream' | 'json'
  ms: number
  /** Trozos/token recibidos (0 en modo json, que no los cuenta) */
  trozos: number
  /** Tokens de SALIDA que reportó el proveedor (0 si no los envía) (#z4) */
  tokens: number
  ok: boolean
  /** Solo el tipo de error (timeout, HTTP429…), nunca el cuerpo */
  error?: string
  cuando: string
}

const MAX_METRICAS = 100
const MAX_PENDIENTES = 100

function almacen(): MetricaIA[] {
  const g = globalThis as typeof globalThis & { __metricasIA?: MetricaIA[] }
  if (!g.__metricasIA) g.__metricasIA = []
  return g.__metricasIA
}

/** Filas aún no escritas en `ia_metricas` (se vacían de forma atómica) */
function pendientes(): MetricaIA[] {
  const g = globalThis as typeof globalThis & { __metricasPendientes?: MetricaIA[] }
  if (!g.__metricasPendientes) g.__metricasPendientes = []
  return g.__metricasPendientes
}

/** Registra una llamada (acierto o fallo): anillo + pendientes + logs. */
export function registrarMetricaIA(
  m: Omit<MetricaIA, 'cuando' | 'tokens'> & { tokens?: number }
): void {
  const completa: MetricaIA = { tokens: 0, ...m, cuando: new Date().toISOString() }

  const lista = almacen()
  lista.push(completa)
  if (lista.length > MAX_METRICAS) lista.splice(0, lista.length - MAX_METRICAS)

  const porEscribir = pendientes()
  porEscribir.push(completa)
  if (porEscribir.length > MAX_PENDIENTES) porEscribir.splice(0, porEscribir.length - MAX_PENDIENTES)

  // En test no se ensucia la salida; el resto sí (grep en Vercel Logs)
  if (process.env.NODE_ENV !== 'test') {
    console.log(
      `[ia] slot=${m.slot} modo=${m.modo} ${m.ok ? 'ok' : 'fallo'} ${m.ms}ms trozos=${m.trozos}${m.tokens ? ` tokens=${m.tokens}` : ''}${m.error ? ` error=${m.error}` : ''}`
    )
    // Best-effort: si el flush muere con la invocación, lo coge el del chat
    void flushMetricasIA()
  }
}

/** Últimas llamadas (las más recientes al final). */
export function metricasIA(): MetricaIA[] {
  return [...almacen()]
}

export interface ResumenSlotIA {
  slot: string
  llamadas: number
  fallos: number
  /** Tokens de salida acumulados en el rango (0 si el proveedor no los da) */
  tokens: number
  /** Latencia media en ms de las llamadas buenas */
  msMedio: number
  /** Latencia de la última llamada a este slot */
  ultimoMs: number
  /** ¿Ha ido bien la última? */
  ultimoOk: boolean
  /** Última vez en ISO */
  ultimo: string
}

/**
 * Agrega por slot (pura e independiente del orden de las filas).
 * `msMedio` solo promedia llamadas buenas: un fallo por timeout no debe
 * disparar la media.
 */
export function agruparMetricas(filas: MetricaIA[]): ResumenSlotIA[] {
  const porSlot = new Map<string, ResumenSlotIA & { sumaMs: number; buenas: number }>()

  for (const m of filas) {
    let r = porSlot.get(m.slot)
    if (!r) {
      r = { slot: m.slot, llamadas: 0, fallos: 0, tokens: 0, msMedio: 0, ultimoMs: 0, ultimoOk: true, ultimo: '', sumaMs: 0, buenas: 0 }
      porSlot.set(m.slot, r)
    }
    r.llamadas += 1
    r.tokens += m.tokens ?? 0
    if (m.ok) {
      r.sumaMs += m.ms
      r.buenas += 1
    } else {
      r.fallos += 1
    }
    // La "última" es la de mayor fecha, venga en el orden que venga
    if (m.cuando >= r.ultimo) {
      r.ultimo = m.cuando
      r.ultimoMs = m.ms
      r.ultimoOk = m.ok
    }
  }

  return [...porSlot.values()].map(r => ({
    slot: r.slot,
    llamadas: r.llamadas,
    fallos: r.fallos,
    tokens: r.tokens,
    msMedio: r.buenas > 0 ? Math.round(r.sumaMs / r.buenas) : 0,
    ultimoMs: r.ultimoMs,
    ultimoOk: r.ultimoOk,
    ultimo: r.ultimo,
  }))
}

/** Agregado por slot de la instancia actual (anello en memoria). */
export function resumenMetricasIA(): ResumenSlotIA[] {
  return agruparMetricas(almacen())
}

/**
 * Vuelca las métricas pendientes a `ia_metricas` (service_role).
 * Nunca lanza; en test no hace nada. El lote se vacía de forma síncrona
 * ANTES del insert, así dos flushes simultáneos no duplican filas.
 */
export async function flushMetricasIA(): Promise<number> {
  if (process.env.NODE_ENV === 'test') return 0
  const lote = pendientes().splice(0, pendientes().length)
  if (lote.length === 0) return 0

  try {
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const admin = createAdminClient()
    const { error } = await admin.from('ia_metricas').insert(lote.map(m => ({
      id: crypto.randomUUID(),
      slot: m.slot,
      modo: m.modo,
      ms: Math.round(m.ms),
      trozos: m.trozos,
      tokens: m.tokens ?? 0,
      ok: m.ok,
      error: m.error ?? null,
      creadoEn: m.cuando,
    })))
    if (error) {
      console.error('[ia-metricas] flush:', error.message)
      // Se devuelven al buffer (con tope) para reintentar en la siguiente
      const devueltas = pendientes()
      devueltas.push(...lote)
      if (devueltas.length > MAX_PENDIENTES) devueltas.splice(0, devueltas.length - MAX_PENDIENTES)
      return 0
    }
    return lote.length
  } catch (e) {
    // Sin SUPABASE_SERVICE_ROLE_KEY (dev local) no se persiste: no rompe nada
    console.error('[ia-metricas] flush:', e instanceof Error ? e.message : typeof e)
    return 0
  }
}

export interface MetricaPorDia {
  /** '2026-12-19' */
  dia: string
  llamadas: number
  fallos: number
  /** media de latencia de las llamadas buenas de ese día (0 si no hubo) */
  msMedio: number
}

export interface HistoricoMetricas {
  porSlot: ResumenSlotIA[]
  porDia: MetricaPorDia[]
  /** total de llamadas del rango */
  total: number
}

/** Agrupa por día ISO (pura, orden independiente) */
export function agruparPorDia(filas: MetricaIA[]): MetricaPorDia[] {
  const porDia = new Map<string, { llamadas: number; fallos: number; sumaMs: number; buenas: number }>()

  for (const m of filas) {
    const dia = m.cuando.slice(0, 10)
    let r = porDia.get(dia)
    if (!r) {
      r = { llamadas: 0, fallos: 0, sumaMs: 0, buenas: 0 }
      porDia.set(dia, r)
    }
    r.llamadas += 1
    if (m.ok) {
      r.sumaMs += m.ms
      r.buenas += 1
    } else {
      r.fallos += 1
    }
  }

  return [...porDia.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dia, r]) => ({
      dia,
      llamadas: r.llamadas,
      fallos: r.fallos,
      msMedio: r.buenas > 0 ? Math.round(r.sumaMs / r.buenas) : 0,
    }))
}

/**
 * Histórico persistido de los últimos `dias` días (para el panel admin):
 * agregado por SLOT (para la tabla) y por DÍA (para la gráfica).
 * La tabla es de service_role: un usuario normal no puede leerla.
 */
export async function historicoMetricas(
  admin: SupabaseClient,
  dias = 7
): Promise<HistoricoMetricas> {
  try {
    const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString()
    const { data, error } = await admin
      .from('ia_metricas')
      .select('slot, modo, ms, trozos, tokens, ok, error, creadoEn')
      .gte('creadoEn', desde)
      .order('creadoEn', { ascending: false })
      .limit(5000)
    if (error) throw error

    const filas: MetricaIA[] = (data ?? []).map(f => ({
      slot: String(f.slot),
      modo: (f.modo === 'json' ? 'json' : 'stream') as MetricaIA['modo'],
      ms: Number(f.ms) || 0,
      trozos: Number(f.trozos) || 0,
      tokens: Number(f.tokens) || 0,
      ok: Boolean(f.ok),
      ...(f.error ? { error: String(f.error) } : {}),
      cuando: String(f.creadoEn),
    }))

    return {
      porSlot: agruparMetricas(filas),
      porDia: agruparPorDia(filas),
      total: filas.length,
    }
  } catch (e) {
    console.error('[ia-metricas] BD:', e instanceof Error ? e.message : typeof e)
    return { porSlot: [], porDia: [], total: 0 }
  }
}
