'use client'

import { useState, useMemo, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { TrendingUp, TrendingDown, Minus, Info, BarChart3 } from 'lucide-react'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { useLanguage } from '@/contexts/language-context'
import { createClient } from '@/lib/supabase/client'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, Legend,
} from 'recharts'

const SECTORES: Record<string, { labelKey: string; ingresos: number; gastos: number; margen: number; horasSemanales: number }> = {
  tecnologia: { labelKey: 'benchmarking.sectorTecnologia', ingresos: 85000, gastos: 38000, margen: 55, horasSemanales: 38 },
  consultoria: { labelKey: 'benchmarking.sectorConsultoria', ingresos: 72000, gastos: 22000, margen: 69, horasSemanales: 40 },
  comercio: { labelKey: 'benchmarking.sectorComercio', ingresos: 65000, gastos: 39000, margen: 40, horasSemanales: 42 },
  hosteleria: { labelKey: 'benchmarking.sectorHosteleria', ingresos: 58000, gastos: 32000, margen: 45, horasSemanales: 45 },
  construccion: { labelKey: 'benchmarking.sectorConstruccion', ingresos: 78000, gastos: 39000, margen: 50, horasSemanales: 43 },
  servicios: { labelKey: 'benchmarking.sectorServicios', ingresos: 60000, gastos: 21000, margen: 65, horasSemanales: 39 },
  profesionales: { labelKey: 'benchmarking.sectorProfesionales', ingresos: 68000, gastos: 17000, margen: 75, horasSemanales: 37 },
}

function formatEuro(v: number): string {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(v)
}

export default function BenchmarkingPage() {
  const { t } = useLanguage()
  const { perfilActivoId } = usePersonaActiva()
  const [sector, setSector] = useState('servicios')
  const [facturas, setFacturas] = useState<{ tipo: string; baseImponible: number; total: number; fechaEmision: string }[]>([])
  const [, setCargando] = useState(true)

  useEffect(() => {
    if (!perfilActivoId) return
    const ahora = new Date()
    const inicioAnio = `${ahora.getFullYear()}-01-01`
    createClient()
      .from('facturas')
      .select('tipo, baseImponible, total, fechaEmision')
      .eq('perfilId', perfilActivoId)
      .gte('fechaEmision', inicioAnio)
      .then(({ data }) => {
        setFacturas((data ?? []))
        setCargando(false)
      })
  }, [perfilActivoId])

  const statsUsuario = useMemo(() => {
    const ingresos = facturas.filter(f => f.tipo === 'ingreso')
    const gastos = facturas.filter(f => f.tipo === 'gasto')
    const totalIngresos = ingresos.reduce((s, f) => s + f.baseImponible, 0)
    const totalGastos = gastos.reduce((s, f) => s + f.baseImponible, 0)
    const margen = totalIngresos > 0 ? ((totalIngresos - totalGastos) / totalIngresos) * 100 : 0
    const mesesConDatos = new Set(ingresos.map(f => f.fechaEmision.slice(0, 7))).size
    const promedioMensual = mesesConDatos > 0 ? totalIngresos / mesesConDatos : 0

    return { totalIngresos, totalGastos, margen, promedioMensual, mesesConDatos }
  }, [facturas])

  const sectorData = SECTORES[sector] ?? SECTORES.servicios!

  const comparativas = useMemo(() => {
    return [
      {
        label: t('benchmarking.ingresosAnuales'),
        valor: statsUsuario.totalIngresos,
        media: sectorData.ingresos,
        unidad: '€',
        mejor: statsUsuario.totalIngresos >= sectorData.ingresos,
        tipo: 'ingresos' as const,
      },
      {
        label: t('benchmarking.gastosAnuales'),
        valor: statsUsuario.totalGastos,
        media: sectorData.gastos,
        unidad: '€',
        mejor: statsUsuario.totalGastos <= sectorData.gastos,
        tipo: 'gastos' as const,
      },
      {
        label: t('benchmarking.margenBeneficio'),
        valor: Math.round(statsUsuario.margen),
        media: sectorData.margen,
        unidad: '%',
        mejor: statsUsuario.margen >= sectorData.margen,
        tipo: 'margen' as const,
      },
    ]
  }, [statsUsuario, sectorData, t])

  const insights = useMemo(() => {
    const msgs: { texto: string; tipo: 'bueno' | 'malo' | 'neutral' }[] = []
    if (statsUsuario.totalIngresos > 0) {
      if (statsUsuario.totalIngresos > sectorData.ingresos) {
        msgs.push({ texto: t('benchmarking.ingresosSuperan').replace('{importe}', formatEuro(statsUsuario.totalIngresos - sectorData.ingresos)), tipo: 'bueno' })
      } else if (statsUsuario.totalIngresos < sectorData.ingresos) {
        msgs.push({ texto: t('benchmarking.ingresosDebajo').replace('{importe}', formatEuro(sectorData.ingresos - statsUsuario.totalIngresos)), tipo: 'malo' })
      } else {
        msgs.push({ texto: t('benchmarking.ingresosIgual'), tipo: 'neutral' })
      }

      if (statsUsuario.margen > sectorData.margen) {
        msgs.push({ texto: t('benchmarking.margenSuperior').replace('{puntos}', String(Math.round(statsUsuario.margen - sectorData.margen))), tipo: 'bueno' })
      } else if (statsUsuario.margen < sectorData.margen) {
        msgs.push({ texto: t('benchmarking.margenInferior').replace('{puntos}', String(Math.round(sectorData.margen - statsUsuario.margen))), tipo: 'malo' })
      }
    }
    return msgs
  }, [statsUsuario, sectorData, t])

  const radarData = useMemo(() => {
    return [
      { subject: t('benchmarking.serieIngresos'), usuario: statsUsuario.totalIngresos > 0 ? Math.min((statsUsuario.totalIngresos / sectorData.ingresos) * 100, 150) : 0, media: 100 },
      { subject: t('benchmarking.serieMargen'), usuario: statsUsuario.margen, media: sectorData.margen },
      { subject: t('benchmarking.serieGastosInv'), usuario: statsUsuario.totalGastos > 0 ? Math.max(100 - (statsUsuario.totalGastos / sectorData.gastos) * 100, 0) : 50, media: 100 },
    ]
  }, [statsUsuario, sectorData, t])

  const barData = useMemo(() => {
    return Object.entries(SECTORES).map(([key, s]) => ({
      name: t(s.labelKey),
      ingresos: s.ingresos,
      ...(key === sector ? { tu: statsUsuario.totalIngresos } : {}),
    }))
  }, [sector, statsUsuario.totalIngresos, t])

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t('benchmarking.titulo')}</h1>
          <p className="text-muted-foreground">{t('benchmarking.subtitulo')}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>{t('benchmarking.sector')}</Label>
          <select
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {Object.entries(SECTORES).map(([key, s]) => (
              <option key={key} value={key}>{t(s.labelKey)}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('benchmarking.tusIngresosAnuales')}</CardDescription>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold">{formatEuro(statsUsuario.totalIngresos)}</span>
            <p className="text-xs text-muted-foreground mt-1">{t('benchmarking.mediaSector').replace('{importe}', formatEuro(sectorData.ingresos))}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('benchmarking.tusGastosAnuales')}</CardDescription>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold">{formatEuro(statsUsuario.totalGastos)}</span>
            <p className="text-xs text-muted-foreground mt-1">{t('benchmarking.mediaSector').replace('{importe}', formatEuro(sectorData.gastos))}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('benchmarking.tuMargen')}</CardDescription>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold">{Math.round(statsUsuario.margen)}%</span>
            <p className="text-xs text-muted-foreground mt-1">{t('benchmarking.mediaSector').replace('{importe}', `${sectorData.margen}%`)}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <BarChart3 className="h-4 w-4" /> {t('benchmarking.ingresosPorSector')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-30} textAnchor="end" height={80} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}k`} />
                  <Tooltip formatter={(value: number) => formatEuro(value)} />
                  <Bar dataKey="ingresos" fill="#8884d8" name={t('benchmarking.mediaSectorSerie')} />
                  <Bar dataKey="tu" fill="#22c55e" name={t('benchmarking.tu')} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Info className="h-4 w-4" /> {t('benchmarking.radarComparativo')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid />
                  <PolarAngleAxis dataKey="subject" />
                  <PolarRadiusAxis angle={30} domain={[0, 150]} />
                  <Radar name={t('benchmarking.tu')} dataKey="usuario" stroke="#22c55e" fill="#22c55e" fillOpacity={0.3} />
                  <Radar name={t('benchmarking.mediaSectorSerie')} dataKey="media" stroke="#8884d8" fill="#8884d8" fillOpacity={0.15} />
                  <Legend />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">{t('benchmarking.comparativaDetallada')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {comparativas.map(c => {
              const diff = c.tipo === 'margen'
                ? c.valor - c.media
                : c.valor - c.media
              const Icon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus
              const color = c.mejor ? 'text-green-600' : 'text-red-600'

              return (
                <div key={c.label}>
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="text-muted-foreground">{c.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">
                        {c.tipo === 'margen' ? `${c.valor}%` : formatEuro(c.valor)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        vs {c.tipo === 'margen' ? `${c.media}%` : formatEuro(c.media)}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden relative">
                    <div
                      className="absolute h-full bg-muted-foreground/30 rounded-full"
                      style={{ width: `${Math.min(c.tipo === 'margen' ? c.media : (c.media / Math.max(c.valor, c.media, 1)) * 100, 100)}%` }}
                    />
                    <div
                      className={`absolute h-full rounded-full ${c.mejor ? 'bg-green-500' : 'bg-red-500'}`}
                      style={{ width: `${Math.min(c.tipo === 'margen' ? c.valor : (c.valor / Math.max(c.valor, c.media, 1)) * 100, 100)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-[10px] text-muted-foreground">0</span>
                    <div className={`flex items-center gap-0.5 text-xs ${color}`}>
                      <Icon className="h-3 w-3" />
                      {diff > 0 ? '+' : ''}{c.tipo === 'margen' ? `${diff}%` : formatEuro(diff)}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {insights.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">{t('benchmarking.insights')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {insights.map((insight, i) => (
                <div
                  key={i}
                  className={`rounded-lg border p-3 text-sm ${
                    insight.tipo === 'bueno'
                      ? 'border-green-200 bg-green-50 dark:bg-green-950 dark:border-green-800'
                      : insight.tipo === 'malo'
                      ? 'border-red-200 bg-red-50 dark:bg-red-950 dark:border-red-800'
                      : 'bg-muted'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {insight.tipo === 'bueno' ? (
                      <TrendingUp className="h-4 w-4 text-green-600" />
                    ) : insight.tipo === 'malo' ? (
                      <TrendingDown className="h-4 w-4 text-red-600" />
                    ) : (
                      <Minus className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span>{insight.texto}</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-6">
          <div className="flex items-start gap-2">
            <Info className="h-4 w-4 text-muted-foreground mt-0.5" />
            <p className="text-xs text-muted-foreground">
              {t('benchmarking.nota')}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
