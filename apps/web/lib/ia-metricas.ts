// ============================================================
// MÉTRICAS DE LA CADENA DE IA (#19)
//
// Para decidir con datos cuándo cambiar de proveedor: latencia, aciertos
// y fallos por slot. Vive en `globalThis` (sobrevive a las invocaciones
// templadas de Vercel dentro de la misma instancia) y además se vuelca
// como línea estructurada `[ia] …` para buscarla en Vercel Logs.
//
// Nada de claves ni cuerpos de respuesta aquí: solo slot, modo, tiempo,
// trozos y código de error.
// ============================================================

export interface MetricaIA {
  slot: string
  /** 'stream' (chat) o 'json' (OCR, FAQ…) */
  modo: 'stream' | 'json'
  ms: number
  /** Trozos/token recibidos (0 en modo json, que no los cuenta) */
  trozos: number
  ok: boolean
  /** Solo el tipo de error (timeout, HTTP429…), nunca el cuerpo */
  error?: string
  cuando: string
}

const MAX_METRICAS = 100

function almacen(): MetricaIA[] {
  const g = globalThis as typeof globalThis & { __metricasIA?: MetricaIA[] }
  if (!g.__metricasIA) g.__metricasIA = []
  return g.__metricasIA
}

/** Registra una llamada (acierto o fallo) y la vuelca a Vercel Logs. */
export function registrarMetricaIA(m: Omit<MetricaIA, 'cuando'>): void {
  const completa: MetricaIA = { ...m, cuando: new Date().toISOString() }
  const lista = almacen()
  lista.push(completa)
  if (lista.length > MAX_METRICAS) lista.splice(0, lista.length - MAX_METRICAS)

  // En test no se ensucia la salida; el resto sí (grep en Vercel Logs)
  if (process.env.NODE_ENV !== 'test') {
    console.log(
      `[ia] slot=${m.slot} modo=${m.modo} ${m.ok ? 'ok' : 'fallo'} ${m.ms}ms trozos=${m.trozos}${m.error ? ` error=${m.error}` : ''}`
    )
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
  /** Latencia media en ms de las llamadas buenas */
  msMedio: number
  /** Latencia de la última llamada a este slot */
  ultimoMs: number
  /** ¿Ha ido bien la última? */
  ultimoOk: boolean
  /** Última vez en ISO */
  ultimo: string
}

/** Agregado por slot para pintarlo en /api/ia/estado. */
export function resumenMetricasIA(): ResumenSlotIA[] {
  const porSlot = new Map<string, ResumenSlotIA>()
  for (const m of almacen()) {
    let r = porSlot.get(m.slot)
    if (!r) {
      r = { slot: m.slot, llamadas: 0, fallos: 0, msMedio: 0, ultimoMs: 0, ultimoOk: true, ultimo: m.cuando }
      porSlot.set(m.slot, r)
    }
    r.llamadas += 1
    if (!m.ok) r.fallos += 1
    // Media móvil simple de las llamadas buenas
    if (m.ok) r.msMedio = Math.round((r.msMedio * (r.llamadas - r.fallos - 1) + m.ms) / Math.max(1, r.llamadas - r.fallos))
    r.ultimoMs = m.ms
    r.ultimoOk = m.ok
    r.ultimo = m.cuando
  }
  return [...porSlot.values()]
}
