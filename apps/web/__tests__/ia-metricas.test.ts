import { describe, it, expect, beforeEach } from 'vitest'
import { registrarMetricaIA, metricasIA, resumenMetricasIA } from '@/lib/ia-metricas'

describe('métricas de la cadena de IA', () => {
  beforeEach(() => {
    // El almacén vive en globalThis: se limpia entre tests
    ;(globalThis as typeof globalThis & { __metricasIA?: unknown[] }).__metricasIA = []
  })

  it('registra las llamadas y las expone en crudo', () => {
    registrarMetricaIA({ slot: 'cloudflare', modo: 'stream', ms: 429, trozos: 12, ok: true })
    const lista = metricasIA()
    expect(lista).toHaveLength(1)
    expect(lista[0]).toMatchObject({ slot: 'cloudflare', modo: 'stream', ms: 429, trozos: 12, ok: true })
    expect(lista[0]!.cuando).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('agrupa por slot con media de latencia y fallos', () => {
    registrarMetricaIA({ slot: 'cloudflare', modo: 'stream', ms: 100, trozos: 5, ok: true })
    registrarMetricaIA({ slot: 'cloudflare', modo: 'stream', ms: 300, trozos: 5, ok: true })
    registrarMetricaIA({ slot: 'cloudflare', modo: 'stream', ms: 50, trozos: 0, ok: false, error: 'HTTP 429' })
    registrarMetricaIA({ slot: 'gratis', modo: 'json', ms: 80, trozos: 0, ok: true })

    const r = resumenMetricasIA()
    const cloudflare = r.find(x => x.slot === 'cloudflare')!
    expect(cloudflare.llamadas).toBe(3)
    expect(cloudflare.fallos).toBe(1)
    expect(cloudflare.msMedio).toBe(200) // media de100 y300 (los fallos no ensucian)
    expect(cloudflare.ultimoOk).toBe(false) // la última fue el fallo
    expect(cloudflare.ultimoMs).toBe(50)

    const gratis = r.find(x => x.slot === 'gratis')!
    expect(gratis.llamadas).toBe(1)
    expect(gratis.fallos).toBe(0)
    expect(gratis.msMedio).toBe(80)
  })

  it('guarda solo el tipo de error, nunca datos del usuario', () => {
    registrarMetricaIA({ slot: 'local', modo: 'stream', ms: 120000, trozos: 0, ok: false, error: 'TimeoutError' })
    const m = metricasIA()[0]!
    expect(Object.keys(m).sort()).toEqual(['cuando', 'error', 'modo', 'ms', 'ok', 'slot', 'tokens', 'trozos'])
    expect(m.error).toBe('TimeoutError')
  })

  it('no acumula para siempre (se queda con las últimas100)', () => {
    for (let i = 0; i < 150; i++) {
      registrarMetricaIA({ slot: 'gratis', modo: 'json', ms: i, trozos: 0, ok: true })
    }
    const lista = metricasIA()
    expect(lista).toHaveLength(100)
    expect(lista[0]!.ms).toBe(50) // las primeras50 se descartan
    expect(lista[99]!.ms).toBe(149)
  })
})
