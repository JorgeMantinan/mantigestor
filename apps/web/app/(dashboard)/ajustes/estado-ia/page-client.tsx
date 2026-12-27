'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Activity, ShieldAlert, RefreshCw, ThumbsUp, ThumbsDown, ArrowLeft, Download, Zap } from 'lucide-react'
import { useLanguage } from '@/contexts/language-context'
import { descargarCsv } from '@/lib/descargar-csv'
import { formatoEuro } from '@/lib/ia-costes'
import { cn } from '@/lib/utils'

interface UsoIA { usados: number; limite: number; restantes: number | null }
interface MetricaSlot {
  slot: string
  llamadas: number
  fallos: number
  /** Tokens de salida acumulados en el rango (0 si el proveedor no los da) */
  tokens: number
  msMedio: number
  ultimoMs: number
  ultimoOk: boolean
  ultimo: string
}
/** Coste en € de un slot para el rango (#z4) */
interface CosteSlot {
  slot: string
  llamadas: number
  tokens: number
  precioEurMillon: number
  costeEur: number
  mesEur: number
}
interface SlotCadena {
  slot: string
  modelo: string
  modeloChat?: string
  formato: string
  timeoutMs: number
}
interface Valoracion {
  valor: 'util' | 'no_util'
  pregunta: string
  respuesta: string
  cuando: string
  perfil: string
}
interface MetricaPorDia {
  dia: string
  llamadas: number
  fallos: number
  msMedio: number
}
interface HistoricoIA {
  porSlot: MetricaSlot[]
  porDia: MetricaPorDia[]
  total: number
}
interface SaludCron {
  ruta: string
  ultima: string | null
  horasDesde: number | null
}
interface SaludApp {
  crons: SaludCron[]
  cronsSinEjecutar: string[]
  ultimaLlamadaIA: string | null
  minutosDesdeIA: number | null
  ultimaActividad: string | null
  volumen: { perfiles: number; facturas: number; mensajesChat: number; push: number }
}
interface EstadoIA {
  admin?: boolean
  uso?: UsoIA | null
  feedback?: { util: number; noUtil: number } | null
  metricas?: MetricaSlot[]
  /** Rango consultado (?dias=7|30|90) */
  dias?: number
  /** Histórico persistido (ia_metricas) del rango consultado */
  metricasHistorico?: HistoricoIA
  /** Salud de la app: crons, frescura y volumen (#s) */
  salud?: SaludApp
  /** Últimos errores capturados (#z1) */
  errores?: { ruta: string; mensaje: string; contexto: string; creadoEn: string }[]
  /** Coste € del rango por proveedor (#z4) */
  costes?: CosteSlot[]
  cadena?: SlotCadena[]
  valoraciones?: Valoracion[]
}

function fechaCorta(iso: string): string {
  try {
    return new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return iso
  }
}

/** "hace3 h" / "hace5 d" a partir de horas transcurridas */
function haceTexto(horas: number | null, t: (k: string) => string): string {
  if (horas === null) return t('estadoIA.nuncaEjecutado')
  if (horas < 48) return t('estadoIA.haceHoras').replace('{x}', String(horas))
  return t('estadoIA.haceDias').replace('{x}', String(Math.round(horas / 24)))
}

export function EstadoIAPageClient() {
  const { t } = useLanguage()
  const [estado, setEstado] = useState<EstadoIA | null>(null)
  const [dias, setDias] = useState(7)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [probando, setProbando] = useState(false)
  const [prueba, setPrueba] = useState<{ resultados: { ok: boolean; ms: number; proveedor: string | null; error?: string }[]; resumen: { pruebas: number; exitosas: number; fallos: number; msMin: number; msMax: number; msMedio: number } } | null>(null)

  const cargar = useCallback(async (rango: number) => {
    setCargando(true)
    setError(null)
    try {
      const res = await fetch(`/api/ia/estado?dias=${rango}`)
      if (!res.ok) throw new Error('Error cargando el estado')
      setEstado((await res.json()) as EstadoIA)
    } catch {
      setError(t('estadoIA.errorCargar'))
    } finally {
      setCargando(false)
    }
  }, [t])

  /** Test de latencia real de la cadena (#r):1-5 llamadas de10 tokens */
  const probarCadena = async () => {
    setProbando(true)
    setError(null)
    try {
      const res = await fetch('/api/ia/probar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pruebas: 3 }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ? String(data.error) : t('estadoIA.errorCargar'))
        return
      }
      setPrueba(data as { resultados: NonNullable<typeof prueba>['resultados']; resumen: NonNullable<typeof prueba>['resumen'] })
    } catch {
      setError(t('estadoIA.errorCargar'))
    } finally {
      setProbando(false)
    }
  }

  useEffect(() => { void cargar(dias) }, [cargar, dias])

  if (cargando) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <h1 className="text-3xl font-heading font-bold tracking-tight">{t('estadoIA.titulo')}</h1>
        <p className="text-muted-foreground">{t('estadoIA.cargando')}</p>
      </div>
    )
  }

  // ── Sin admin: ni datos, ni tablas ──────────────────────────────────────
  if (!estado?.admin) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-destructive" aria-hidden="true" />
              {t('estadoIA.soloAdmin')}
            </CardTitle>
            <CardDescription>{t('estadoIA.soloAdminDetalle')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/ajustes">
              <Button variant="outline" className="gap-2">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {t('estadoIA.volver')}
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  const metricas = estado.metricas ?? []
  const historico = estado.metricasHistorico ?? { porSlot: [], porDia: [], total: 0 }
  const porDia = historico.porDia
  const cadena = estado.cadena ?? []
  const valoraciones = estado.valoraciones ?? []
  const costes = estado.costes ?? []
  const costeTotalRango = costes.reduce((s, c) => s + c.costeEur, 0)
  const costeTotalMes = costes.reduce((s, c) => s + c.mesEur, 0)
  /** ¿Al menos un slot tiene precio? Si no, ni el total ni las filas calculan */
  const hayPrecios = costes.some(c => c.precioEurMillon !== null)

  /** Exporta el rango consultado a CSV (anti-fórmulas con celdaCsv) */
  const descargarMetricas = () => {
    const filas: string[][] = [
        [t('estadoIA.csvPorSlot').replace('{n}', String(estado.dias ?? dias))],
      ['slot', 'llamadas', 'fallos', 'tokens', 'msMedio', 'ultimoMs', 'ultimaOk', 'ultima'],
      ...historico.porSlot.map(m => [
        m.slot, String(m.llamadas), String(m.fallos), String(m.tokens ?? 0), String(m.msMedio), String(m.ultimoMs),
        m.ultimoOk ? 'si' : 'no', m.ultimo,
      ]),
      [],
      [t('estadoIA.csvPorDia')],
      ['dia', 'llamadas', 'fallos', 'msMedio'],
      ...porDia.map(d => [d.dia, String(d.llamadas), String(d.fallos), String(d.msMedio)]),
      [],
      [t('estadoIA.csvCoste')],
      ['slot', 'tokens', 'precioEurMillon', 'costeRangoEur', 'estimadoMesEur'],
      ...costes.map(c => [
        c.slot, String(c.tokens), String(c.precioEurMillon), String(c.costeEur), String(c.mesEur),
      ]),
    ]
    descargarCsv(filas, `estado-ia-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  // Gráfica: barras por día (verde = llamadas, rojo = proporción de fallos)
  const maxDia = Math.max(1, ...porDia.map(d => d.llamadas))

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10">
            <Activity className="h-7 w-7 text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-3xl font-heading font-bold tracking-tight">{t('estadoIA.titulo')}</h1>
            <p className="text-muted-foreground">{t('estadoIA.subtitulo')}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {historico.porSlot.length > 0 && (
            <Button variant="outline" onClick={descargarMetricas} className="gap-2">
              <Download className="h-4 w-4" aria-hidden="true" />
              {t('estadoIA.descargarCsv')}
            </Button>
          )}
          <Button variant="outline" onClick={() => void cargar(dias)} disabled={cargando} className="gap-2">
            <RefreshCw className={cn('h-4 w-4', cargando && 'animate-spin')} aria-hidden="true" />
            {t('estadoIA.refrescar')}
          </Button>
          <Button variant="outline" onClick={() => void probarCadena()} disabled={probando} className="gap-2">
            <Zap className={cn('h-4 w-4', probando && 'animate-pulse')} aria-hidden="true" />
            {probando ? t('estadoIA.probando') : t('estadoIA.probar')}
          </Button>
        </div>
      </div>

      {/* Resultado del test de latencia (#r) */}
      {prueba && (
        <Card>
          <CardContent className="pt-6 text-sm">
            <p className="font-medium">
              {t('estadoIA.pruebaResultado')
                .replace('{ok}', String(prueba.resumen.exitosas))
                .replace('{total}', String(prueba.resumen.pruebas))
                .replace('{media}', String(prueba.resumen.msMedio))
                .replace('{min}', String(prueba.resumen.msMin))
                .replace('{max}', String(prueba.resumen.msMax))}
            </p>
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {prueba.resultados.map((r, i) => (
                <li key={i}>
                  {i + 1}. {r.ok ? t('estadoIA.ok') : t('estadoIA.fallo')} · {r.ms} ms
                  {r.proveedor ? ` · ${r.proveedor}` : r.error ? ` · ${r.error}` : ''}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {/* ── Uso y valoraciones del propio usuario ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('estadoIA.usoMes')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-6 text-sm">
          <div>
            <p className="text-2xl font-bold">
              {estado.uso ? `${estado.uso.usados}${estado.uso.limite > 0 ? ` / ${estado.uso.limite}` : ''}` : '—'}
            </p>
            <p className="text-xs text-muted-foreground">
              {estado.uso && estado.uso.limite === 0 ? t('estadoIA.sinLimite') : t('estadoIA.preguntasMes')}
            </p>
          </div>
          <div>
            <p className="text-2xl font-bold text-green-600 dark:text-green-400">{estado.feedback?.util ?? 0}</p>
            <p className="text-xs text-muted-foreground">{t('estadoIA.util')}</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-red-600 dark:text-red-400">{estado.feedback?.noUtil ?? 0}</p>
            <p className="text-xs text-muted-foreground">{t('estadoIA.noUtil')}</p>
          </div>
        </CardContent>
      </Card>

      {/* ── Salud de la app (#s): crons, frescura y volumen ── */}
      {estado.salud && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('estadoIA.saludTitulo')}</CardTitle>
            <CardDescription>{t('estadoIA.saludDetalle')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t('estadoIA.volumen')
                .replace('{p}', String(estado.salud.volumen.perfiles))
                .replace('{f}', String(estado.salud.volumen.facturas))
                .replace('{c}', String(estado.salud.volumen.mensajesChat))
                .replace('{s}', String(estado.salud.volumen.push))}
            </p>
            <p className="text-xs text-muted-foreground">
              {estado.salud.minutosDesdeIA !== null
                ? t('estadoIA.ultimaLlamada').replace('{x}', String(estado.salud.minutosDesdeIA))
                : t('estadoIA.ultimaLlamadaNunca')}
              {estado.salud.ultimaActividad && (
                <> · {t('estadoIA.ultimaActividad')}: {fechaCorta(estado.salud.ultimaActividad)}</>
              )}
            </p>

            <div className="grid gap-1 sm:grid-cols-2">
              {estado.salud.crons.map(c => {
                const rojo = c.horasDesde !== null && c.horasDesde > 168 // >7 días
                const ambar = c.horasDesde !== null && c.horasDesde > 36 && !rojo
                return (
                  <div key={c.ruta} className="flex items-center justify-between gap-2 rounded border px-2 py-1 text-xs">
                    <span className="truncate font-mono">{c.ruta.replace('/api/cron/', '')}</span>
                    <span className={cn(
                      'shrink-0 font-medium',
                      !c.ultima ? 'text-destructive'
                        : rojo ? 'text-red-600 dark:text-red-400'
                          : ambar ? 'text-amber-600 dark:text-amber-400'
                            : 'text-green-600 dark:text-green-400'
                    )}>
                      {haceTexto(c.horasDesde, t)}
                    </span>
                  </div>
                )
              })}
            </div>

            {estado.salud.cronsSinEjecutar.length > 0 && (
              <p className="text-xs font-medium text-destructive">
                {t('estadoIA.cronsFaltantes').replace('{n}', String(estado.salud.cronsSinEjecutar.length))}
                {' → '}
                <span className="font-mono">{estado.salud.cronsSinEjecutar.map(r => r.replace('/api/cron/', '')).join(', ')}</span>
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Últimos errores (#z1) ── */}
      {estado.errores && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('estadoIA.erroresTitulo')}</CardTitle>
            <CardDescription>{t('estadoIA.erroresDetalle')}</CardDescription>
          </CardHeader>
          <CardContent>
            {estado.errores.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('estadoIA.sinErrores')}</p>
            ) : (
              <ul className="space-y-1.5">
                {estado.errores.map((e, i) => (
                  <li key={`${e.creadoEn}-${i}`} className="rounded border px-2 py-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 text-muted-foreground">
                      <span className="font-mono truncate">{e.ruta}</span>
                      <span className="shrink-0">{fechaCorta(e.creadoEn)} · {e.contexto}</span>
                    </div>
                    <p className="mt-0.5 break-words">{e.mensaje}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">{t('estadoIA.notaErrores')}</p>
          </CardContent>
        </Card>
      )}

      {/* ── Cadena configurada ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('estadoIA.cadena')}</CardTitle>
          <CardDescription>{t('estadoIA.cadenaDetalle')}</CardDescription>
        </CardHeader>
        <CardContent>
          {cadena.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('estadoIA.sinCadena')}</p>
          ) : (
            <div className="space-y-2">
              {cadena.map(s => (
                <div key={s.slot} className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                  <span className="rounded bg-primary/10 px-2 py-0.5 text-xs font-semibold uppercase">{s.slot}</span>
                  <span className="font-mono text-xs">{s.modelo}</span>
                  {s.modeloChat && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                      {t('estadoIA.modeloChat')}: <span className="font-mono">{s.modeloChat}</span>
                    </span>
                  )}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {s.formato} · {s.timeoutMs} ms
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Métricas: histórico persistido + gráfica + instancia actual ── */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">{t('estadoIA.metricas')}</CardTitle>
              <CardDescription>{t('estadoIA.metricas7dDetalle')}</CardDescription>
            </div>
            <div className="flex gap-1">
              {[7, 30, 90].map(rango => (
                <Button
                  key={rango}
                  size="sm"
                  variant={dias === rango ? 'default' : 'outline'}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setDias(rango)}
                  aria-pressed={dias === rango}
                >
                  {rango} {t('estadoIA.dias')}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {porDia.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {metricas.length === 0 ? t('estadoIA.sinMetricas') : t('estadoIA.sinMetricas7d')}
            </p>
          ) : (
            <>
              {/* Gráfica de llamadas por día (CSS puro, sin librería) */}
              <div className="mb-4">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {t('estadoIA.porDia')}
                </p>
                <div className="flex h-24 items-end gap-[3px]">
                  {porDia.map(d => {
                    const alto = Math.max(6, Math.round((d.llamadas / maxDia) * 100))
                    const pctFallo = d.llamadas > 0 ? Math.round((d.fallos / d.llamadas) * 100) : 0
                    return (
                      <div
                        key={d.dia}
                        className="flex h-full flex-1 items-end"
                        title={t('estadoIA.tooltipDia')
                          .replace('{dia}', d.dia)
                          .replace('{llamadas}', String(d.llamadas))
                          .replace('{fallo}', String(d.fallos))
                          .replace('{ms}', String(d.msMedio))}
                      >
                        <div
                          className="w-full overflow-hidden rounded-t bg-emerald-500/70"
                          style={{ height: `${alto}%` }}
                        >
                          {pctFallo > 0 && (
                            <div className="w-full bg-red-500" style={{ height: `${pctFallo}%` }} />
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
                  <span>{porDia[0]?.dia}</span>
                  <span>{t('estadoIA.totalLlamadas')}: {historico.total}</span>
                  <span>{porDia[porDia.length - 1]?.dia}</span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                      <th className="py-2 pr-3">{t('estadoIA.slot')}</th>
                      <th className="py-2 pr-3 text-right">{t('estadoIA.llamadas')}</th>
                      <th className="py-2 pr-3 text-right">{t('estadoIA.fallos')}</th>
                      <th className="py-2 pr-3 text-right">{t('estadoIA.tokens')}</th>
                      <th className="py-2 pr-3 text-right">{t('estadoIA.msMedio')}</th>
                      <th className="py-2 pr-3 text-right">{t('estadoIA.ultimo')}</th>
                      <th className="py-2 text-right">{t('estadoIA.estado')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historico.porSlot.map(m => (
                      <tr key={m.slot} className="border-b last:border-0">
                        <td className="py-2 pr-3 font-medium">{m.slot}</td>
                        <td className="py-2 pr-3 text-right">{m.llamadas}</td>
                        <td className={cn('py-2 pr-3 text-right', m.fallos > 0 && 'text-red-600 dark:text-red-400')}>
                          {m.fallos}
                        </td>
                        <td className="py-2 pr-3 text-right text-muted-foreground">{m.tokens ?? 0}</td>
                        <td className="py-2 pr-3 text-right">{m.msMedio} ms</td>
                        <td className="py-2 pr-3 text-right text-xs text-muted-foreground">{fechaCorta(m.ultimo)}</td>
                        <td className="py-2 text-right">
                          <span className={cn(
                            'rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase',
                            m.ultimoOk ? 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300'
                              : 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                          )}>
                            {m.ultimoOk ? t('estadoIA.ok') : t('estadoIA.fallo')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            <span className="font-medium">{t('estadoIA.instancia')}:</span>{' '}
            {metricas.length > 0
              ? metricas.map(m => `${m.slot} · ${m.llamadas} (${m.fallos} ${t('estadoIA.fallos').toLowerCase()}, ${m.msMedio} ms)`).join('  ·  ')
              : t('estadoIA.sinMetricas')}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{t('estadoIA.notaInstancia')}</p>
        </CardContent>
      </Card>

      {/* ── Coste € por proveedor (#z4) ── */}
      {estado.costes && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('estadoIA.costeTitulo')}</CardTitle>
            <CardDescription>{t('estadoIA.costeDetalle')}</CardDescription>
          </CardHeader>
          <CardContent>
            {costes.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('estadoIA.costeSinCostes')}</p>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap gap-8">
                  <div>
                    <p className="text-2xl font-bold">{hayPrecios ? formatoEuro(costeTotalRango) : '—'}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('estadoIA.costeRango').replace('{dias}', String(estado.dias ?? dias))}
                    </p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{hayPrecios ? formatoEuro(costeTotalMes) : '—'}</p>
                    <p className="text-xs text-muted-foreground">{t('estadoIA.costeMes')}</p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                        <th className="py-2 pr-3">{t('estadoIA.slot')}</th>
                        <th className="py-2 pr-3 text-right">{t('estadoIA.llamadas')}</th>
                        <th className="py-2 pr-3 text-right">{t('estadoIA.tokens')}</th>
                        <th className="py-2 pr-3 text-right">{t('estadoIA.costePrecio')}</th>
                        <th className="py-2 pr-3 text-right">{t('estadoIA.costeRangoCol')}</th>
                        <th className="py-2 text-right">{t('estadoIA.costeMes')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {costes.map(c => (
                        <tr key={c.slot} className="border-b last:border-0">
                          <td className="py-2 pr-3 font-medium uppercase">{c.slot}</td>
                          <td className="py-2 pr-3 text-right">{c.llamadas}</td>
                          <td className="py-2 pr-3 text-right text-muted-foreground">{c.tokens}</td>
                          <td className="py-2 pr-3 text-right text-muted-foreground">
                            {c.precioEurMillon !== null ? `${c.precioEurMillon} €` : '—'}
                          </td>
                          <td className="py-2 pr-3 text-right">
                            {c.precioEurMillon !== null ? formatoEuro(c.costeEur) : '—'}
                          </td>
                          <td className="py-2 text-right font-medium">
                            {c.precioEurMillon !== null ? formatoEuro(c.mesEur) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">{t('estadoIA.costeNota')}</p>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Últimas valoraciones (todos los perfiles) ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('estadoIA.valoracionesRecientes')}</CardTitle>
          <CardDescription>{t('estadoIA.valoracionesDetalle')}</CardDescription>
        </CardHeader>
        <CardContent>
          {valoraciones.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('estadoIA.sinValoraciones')}</p>
          ) : (
            <ul className="space-y-3">
              {valoraciones.map((v, i) => (
                <li key={`${v.cuando}-${i}`} className="rounded-lg border p-3 text-sm">
                  <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
                    {v.valor === 'util'
                      ? <ThumbsUp className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
                      : <ThumbsDown className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />}
                    <span>{fechaCorta(v.cuando)}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">{v.perfil}</span>
                    <span className="ml-auto uppercase">{v.valor === 'util' ? t('estadoIA.util') : t('estadoIA.noUtil')}</span>
                  </div>
                  <p className="font-medium">{v.pregunta || '—'}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{v.respuesta}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
