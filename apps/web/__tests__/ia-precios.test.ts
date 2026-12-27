import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { precioSlot, calcularCostes } from '@/lib/ia-costes'
import type { ResumenSlotIA } from '@/lib/ia-metricas'

// ============================================================
// AUDITORÍA DE PRECIOS DE LA IA (#z4)
//
// "El precio de la env tiene que cuadrar con el modelo configurado":
// si alguien cambia IA_PAGA_MODELO por un modelo caro y no toca
// IA_PAGA_PRECIO_EUR_MILLON, este test CASCA y obliga a poner el
// precio real en vez de dejar una cifra obsoleta.
//
// Fuentes verificadas el23/12/2026 (precios de SALIDA, el único tipo
// que contabiliza MetricaIA.tokens):
// · Anthropic Haiku5.5 → $0,50 /M (hasta100K de prompt)
// · Cloudflare mistral-small-3.1-24b → $0,555 /M
// · OpenRouter `:free` →0
// · Ollama local →0 (sin coste marginal)
// USD→EUR0,9365 (Frankfurter,23/12/2026).
//
// NOTA: el test lee `.env.local`. Vercel debe llevar los MISMOS valores
// (no se puede comprobar desde aquí; se cambian con `vercel env add`).
// ============================================================

const CATALOGO: { modelo: RegExp; eurMillon: number; fuente: string }[] = [
  { modelo: /claude-haiku-5/i, eurMillon: 0.47, fuente: 'Anthropic $0,50/M salida ×0,9365' },
  // mistral-small respondía SIN NÚMEROS (verificado26/12: "Form (IVA)", "21%" → "%")
  // y se sustituyó por llama-3.3-70b, que sí los devuelve
  { modelo: /llama-3\.3-70b/i, eurMillon: 2.11, fuente: 'Cloudflare llama-3.3-70b $2,253/M salida ×0,9365' },
  { modelo: /mistral-small-3\.1/i, eurMillon: 0.52, fuente: 'Cloudflare $0,555/M salida ×0,9365 (sin uso: perdía dígitos)' },
  { modelo: /:free\b/i, eurMillon: 0, fuente: 'OpenRouter modelo gratuito (:free)' },
  { modelo: /qwen2\.5vl/i, eurMillon: 0, fuente: 'Ollama local: sin coste marginal' },
]

function leerEnvLocal(): Record<string, string> {
  const ruta = path.join(__dirname, '..', '..', '..', '.env.local')
  if (!fs.existsSync(ruta)) return {}
  const vars: Record<string, string> = {}
  for (const linea of fs.readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const i = linea.indexOf('=')
    if (i <= 0) continue
    const clave = linea.slice(0, i).trim()
    if (/^IA_[A-Z0-9_]+$/.test(clave)) vars[clave] = linea.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
  return vars
}

const envLocal = leerEnvLocal()
const slots = Object.keys(envLocal)
  .filter(k => /_MODELO$/.test(k))
  .map(k => k.replace(/^IA_/, '').replace(/_MODELO$/, ''))

const previo: Record<string, string | undefined> = {}
afterEach(() => {
  for (const [k, v] of Object.entries(previo)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

function fijarPrecio(slot: string, valor: string | undefined) {
  const clave = `IA_${slot.toUpperCase()}_PRECIO_EUR_MILLON`
  previo[clave] = process.env[clave]
  if (valor === undefined) delete process.env[clave]
  else process.env[clave] = valor
}

describe('auditoría de precios: la env cuadra con el modelo configurado', () => {
  it('encuentra al menos los4 slots vivos en .env.local', () => {
    // Si esto falla, no se puede auditar nada (falta el .env.local o cambió la cadena)
    expect(slots.length).toBeGreaterThanOrEqual(4)
    for (const slot of ['CLOUDFLARE', 'GRATIS', 'LOCAL', 'PAGA']) {
      expect(slots, `falta IA_${slot}_MODELO en .env.local`).toContain(slot)
    }
  })

  for (const slot of slots) {
    it(`IA_${slot}: el precio del catálogo cuadra con el precio configurado`, () => {
      const modelo = envLocal[`IA_${slot}_MODELO`] ?? ''
      const regla = CATALOGO.find(c => c.modelo.test(modelo))
      expect(
        regla,
        `Modelo "${modelo}" sin precio conocido: añade su precio de lista al CATALOGO de ia-precios.test.ts (fuente + fecha) y a IA_${slot}_PRECIO_EUR_MILLON`
      ).toBeDefined()

      const precioConfigurado = envLocal[`IA_${slot}_PRECIO_EUR_MILLON`]
      expect(
        precioConfigurado,
        `Falta IA_${slot}_PRECIO_EUR_MILLON en .env.local y en Vercel (catálogo: ${regla!.fuente})`
      ).toBeDefined()

      fijarPrecio(slot, precioConfigurado)
      expect(
        precioSlot(slot),
        `IA_${slot} (${modelo}) debería costar ${regla!.eurMillon} €/M — ${regla!.fuente}; está a ${precioConfigurado}`
      ).toBe(regla!.eurMillon)
    })
  }

  it('todos los slots de IA_CADENA tienen precio definido', () => {
    const cadena = (envLocal.IA_CADENA ?? '').split(',').map(s => s.trim()).filter(Boolean)
    expect(cadena.length).toBeGreaterThan(0)
    for (const slot of cadena) {
      expect(
        envLocal[`IA_${slot.toUpperCase()}_PRECIO_EUR_MILLON`],
        `El slot "${slot}" está en la cadena pero no tiene IA_${slot.toUpperCase()}_PRECIO_EUR_MILLON`
      ).toBeDefined()
    }
  })

  it('el coste de un millón de tokens es el que dice la lista oficial', () => {
    const resumen = (slot: string): ResumenSlotIA[] => [
      { slot, llamadas: 10, fallos: 0, tokens: 1_000_000, msMedio: 800, ultimoMs: 800, ultimoOk: true, ultimo: '' },
    ]

    fijarPrecio('cloudflare', '0.52')
    expect(calcularCostes(resumen('cloudflare'), 30)[0]!.costeEur).toBe(0.52)

    fijarPrecio('paga', '0.47')
    expect(calcularCostes(resumen('paga'), 30)[0]!.costeEur).toBe(0.47)

    fijarPrecio('gratis', '0')
    const gratis = calcularCostes(resumen('gratis'), 30)[0]!
    expect(gratis.precioEurMillon).toBe(0) // env a0 = gratis de verdad
    expect(gratis.costeEur).toBe(0)

    // Sin env → null («—»), nunca un precio inventado
    fijarPrecio('local', undefined)
    const sinPrecio = calcularCostes(resumen('local'), 30)[0]!
    expect(sinPrecio.precioEurMillon).toBeNull()
    expect(sinPrecio.costeEur).toBe(0)
  })

  it('.env.example documenta las4 envs de precio (para quien despliegue nuevo)', () => {
    const ejemplo = fs.readFileSync(path.join(__dirname, '..', '..', '..', '.env.example'), 'utf8')
    for (const slot of ['CLOUDFLARE', 'PAGA', 'GRATIS', 'LOCAL']) {
      expect(ejemplo, `falta IA_${slot}_PRECIO_EUR_MILLON en .env.example`)
        .toContain(`IA_${slot}_PRECIO_EUR_MILLON`)
    }
  })
})
