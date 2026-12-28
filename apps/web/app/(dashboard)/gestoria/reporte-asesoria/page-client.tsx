'use client'

import { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { useLanguage } from '@/contexts/language-context'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { FileText, Download, Mail, ChevronLeft, ChevronRight, CheckCircle2, XCircle, Receipt, PiggyBank, Landmark, Building2 } from 'lucide-react'
import {
  generarReporteAsesoria, exportarReporteAsesoriaPDF,
  type ReporteAsesoria, type FacturaAsesoria, type PerfilDatos,
} from '@/lib/reporte-asesoria'

const formatMoney = (cents: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100)

const formatPct = (v: number) =>
  new Intl.NumberFormat('es-ES', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v / 100)

export function ReporteAsesoriaPageClient() {
  const { perfilActivoId } = usePersonaActiva()
  const { t } = useLanguage()
  const [reporte, setReporte] = useState<ReporteAsesoria | null>(null)
  const [anyo, setAnyo] = useState(new Date().getFullYear())
  const [cargando, setCargando] = useState(true)
  const [exportando, setExportando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const getSupabase = useCallback(() => createClient(), [])

  const cargarDatos = useCallback(async () => {
    setCargando(true)
    const supabase = getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setCargando(false); return }

    const perfilId = perfilActivoId ?? user.id

    const [facturasRes, perfilRes] = await Promise.all([
      supabase
        .from('facturas')
        .select('tipo, numero, emisorReceptor, nifContraparte, fechaEmision, baseImponible, iva, total, estado, categoriaGasto')
        .eq('perfilId', perfilId)
        .gte('fechaEmision', `${anyo}-01-01`)
        .lt('fechaEmision', `${anyo + 1}-01-01`)
        .limit(2000),
      supabase
        .from('perfiles')
        .select('nombre, nif, direccion, email')
        .eq('id', perfilId)
        .single(),
    ])

    if (facturasRes.error || !perfilRes.data) {
      setCargando(false)
      return
    }

    const facturas: FacturaAsesoria[] = ((facturasRes.data ?? []) as Record<string, unknown>[]).map(f => ({
      tipo: f.tipo as 'emitida' | 'recibida',
      numero: f.numero as string,
      emisorReceptor: f.emisorReceptor as string,
      nifContraparte: (f.nifContraparte as string) ?? null,
      fechaEmision: f.fechaEmision as string,
      baseImponible: f.baseImponible as number,
      iva: f.iva as number,
      total: f.total as number,
      estado: f.estado as string,
      categoriaGasto: (f.categoriaGasto as string) ?? null,
    }))

    const perfil: PerfilDatos = {
      nombre: (perfilRes.data as Record<string, unknown>).nombre as string | null,
      nif: (perfilRes.data as Record<string, unknown>).nif as string | null,
      direccion: ((perfilRes.data as Record<string, unknown>).direccion as string) ?? null,
      email: ((perfilRes.data as Record<string, unknown>).email as string) ?? null,
    }

    const resultado = generarReporteAsesoria(facturas, anyo, perfil)
    setReporte(resultado)
    setCargando(false)
  }, [getSupabase, perfilActivoId, anyo])

  useEffect(() => { void cargarDatos() }, [cargarDatos])

  const handleExportPDF = async () => {
    if (!reporte) return
    setExportando(true)
    try {
      await exportarReporteAsesoriaPDF(reporte)
    } finally {
      setExportando(false)
    }
  }

  const handleEnviarEmail = async () => {
    if (!reporte) return
    setEnviando(true)
    try {
      const supabase = getSupabase()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const modelosPresentados = reporte.modelosPresentados.filter(m => m.presentado).map(m => m.modelo).join(', ')
      const modelosPendientes = reporte.modelosPresentados.filter(m => !m.presentado).map(m => m.modelo).join(', ') || t('reporteAsesoria.ninguno')

      const asunto = t('reporteAsesoria.asunto')
        .replace('{anyo}', String(reporte.anyo))
        .replace('{cliente}', reporte.cliente.nombre ?? reporte.cliente.nif ?? '')
      const cuerpo = [
        t('reporteAsesoria.cuerpoIntro').replace('{anyo}', String(reporte.anyo)),
        '',
        t('reporteAsesoria.cuerpoResumen'),
        `- ${t('reporteAsesoria.cuerpoIngresos')}: ${formatMoney(reporte.resumenFiscal.totalIngresos)}`,
        `- ${t('reporteAsesoria.cuerpoGastos')}: ${formatMoney(reporte.resumenFiscal.totalGastos)}`,
        `- ${t('reporteAsesoria.cuerpoBeneficio')}: ${formatMoney(reporte.resumenFiscal.beneficioNeto)}`,
        `- ${t('reporteAsesoria.cuerpoIvaNeto')}: ${formatMoney(reporte.resumenFiscal.ivaNetoAnual)}`,
        `- ${t('reporteAsesoria.cuerpoRetenciones')}: ${formatMoney(reporte.resumenFiscal.retencionesSoportadas)}`,
        '',
        t('reporteAsesoria.cuerpoPresentados').replace('{modelos}', modelosPresentados),
        t('reporteAsesoria.cuerpoPendientes').replace('{modelos}', modelosPendientes),
        '',
        t('reporteAsesoria.cuerpoPie'),
      ].join('\n')

      const mailtoLink = `mailto:?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`
      window.open(mailtoLink, '_blank')
    } finally {
      setEnviando(false)
    }
  }

  const numPresentados = reporte?.modelosPresentados.filter(m => m.presentado).length ?? 0
  const numPendientes = reporte?.modelosPresentados.filter(m => !m.presentado).length ?? 0

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10">
            <FileText className="h-7 w-7 text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-3xl font-heading font-bold tracking-tight">{t('reporteAsesoria.titulo')}</h1>
            <p className="text-muted-foreground">
              {t('reporteAsesoria.subtitulo').replace('{anyo}', String(anyo))}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setAnyo(y => y - 1)}>
            <ChevronLeft className="mr-1 h-4 w-4" /> {anyo - 1}
          </Button>
          <span className="text-sm font-medium px-2">{anyo}</span>
          <Button variant="outline" size="sm" onClick={() => setAnyo(y => y + 1)} disabled={anyo >= new Date().getFullYear()}>
            {anyo + 1} <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
          {reporte && (
            <>
              <Button size="sm" onClick={() => void handleExportPDF()} disabled={exportando}>
                <Download className="mr-1.5 h-4 w-4" />
                {exportando ? t('reporteAsesoria.generando') : t('reporteAsesoria.descargarPdf')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void handleEnviarEmail()} disabled={enviando}>
                <Mail className="mr-1.5 h-4 w-4" />
                {enviando ? t('reporteAsesoria.abriendo') : t('reporteAsesoria.enviarEmail')}
              </Button>
            </>
          )}
        </div>
      </div>

      {cargando ? (
        <div className="space-y-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : !reporte ? (
        <p className="text-sm text-muted-foreground text-center py-6">{t('reporteAsesoria.sinDatos')}</p>
      ) : (
        <>
          {/* Datos del cliente */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Building2 className="h-5 w-5 text-primary" aria-hidden="true" />
                {t('reporteAsesoria.datosCliente')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.nombre')}</p>
                  <p className="text-sm font-medium mt-1">{reporte.cliente.nombre ?? '—'}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.nif')}</p>
                  <p className="text-sm font-medium mt-1">{reporte.cliente.nif ?? '—'}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.direccion')}</p>
                  <p className="text-sm font-medium mt-1">{reporte.cliente.direccion ?? '—'}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.email')}</p>
                  <p className="text-sm font-medium mt-1">{reporte.cliente.email ?? '—'}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* KPIs */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{t('reporteAsesoria.ingresosTotales')}</CardTitle>
                <PiggyBank className="h-4 w-4 text-green-600" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-600">{formatMoney(reporte.resumenFiscal.totalIngresos)}</div>
                <p className="text-xs text-muted-foreground">{t('reporteAsesoria.facturasEmitidas').replace('{n}', String(reporte.resumenFiscal.totalFacturasEmitidas))}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{t('reporteAsesoria.gastosTotales')}</CardTitle>
                <Receipt className="h-4 w-4 text-red-600" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-red-600">{formatMoney(reporte.resumenFiscal.totalGastos)}</div>
                <p className="text-xs text-muted-foreground">{t('reporteAsesoria.facturasRecibidas').replace('{n}', String(reporte.resumenFiscal.totalFacturasRecibidas))}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{t('reporteAsesoria.ivaNetoAnual')}</CardTitle>
                <Landmark className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${reporte.resumenFiscal.ivaNetoAnual >= 0 ? 'text-red-600' : 'text-green-600'}`}>
                  {formatMoney(Math.abs(reporte.resumenFiscal.ivaNetoAnual))}
                </div>
                <p className="text-xs text-muted-foreground">{reporte.resumenFiscal.ivaNetoAnual >= 0 ? t('reporteAsesoria.aIngresar') : t('reporteAsesoria.aCompensar')}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{t('reporteAsesoria.modelos')}</CardTitle>
                <CheckCircle2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-green-600">{numPresentados}</span>
                  <span className="text-sm text-muted-foreground">{t('reporteAsesoria.presentados')}</span>
                  {numPendientes > 0 && (
                    <Badge variant="destructive" className="text-xs">{t('reporteAsesoria.pendientesBadge').replace('{n}', String(numPendientes))}</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">{t('reporteAsesoria.deModelos').replace('{n}', String(reporte.modelosPresentados.length))}</p>
              </CardContent>
            </Card>
          </div>

          {/* Resumen fiscal */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('reporteAsesoria.resumenFiscal')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.beneficioNeto')}</p>
                  <p className={`text-2xl font-bold mt-1 ${reporte.resumenFiscal.beneficioNeto >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {formatMoney(reporte.resumenFiscal.beneficioNeto)}
                  </p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.ivaRepercutidoTotal')}</p>
                  <p className="text-2xl font-bold mt-1">{formatMoney(reporte.resumenFiscal.ivaRepercutidoTotal)}</p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.ivaSoportadoTotal')}</p>
                  <p className="text-2xl font-bold mt-1">{formatMoney(reporte.resumenFiscal.ivaSoportadoTotal)}</p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.retencionesSoportadas')}</p>
                  <p className="text-2xl font-bold mt-1">{formatMoney(reporte.resumenFiscal.retencionesSoportadas)}</p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.irpfRetenciones')}</p>
                  <p className="text-2xl font-bold mt-1">{formatMoney(reporte.resumenFiscal.irpfRetenciones)}</p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.totalFacturas')}</p>
                  <p className="text-2xl font-bold mt-1">{reporte.resumenFiscal.totalFacturasEmitidas + reporte.resumenFiscal.totalFacturasRecibidas}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t('reporteAsesoria.emitidasRecibidas').replace('{emitidas}', String(reporte.resumenFiscal.totalFacturasEmitidas)).replace('{recibidas}', String(reporte.resumenFiscal.totalFacturasRecibidas))}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* IVA por trimestre */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('reporteAsesoria.ivaTrimestre')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">{t('reporteAsesoria.trimestre')}</th>
                      <th className="px-3 py-2 text-right">{t('reporteAsesoria.baseEmitidas')}</th>
                      <th className="px-3 py-2 text-right">{t('reporteAsesoria.baseRecibidas')}</th>
                      <th className="px-3 py-2 text-right">{t('reporteAsesoria.ivaRepercutido')}</th>
                      <th className="px-3 py-2 text-right">{t('reporteAsesoria.ivaSoportado')}</th>
                      <th className="px-3 py-2 text-right">{t('reporteAsesoria.ivaNeto')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reporte.ivaPorTrimestre.map(trim => (
                      <tr key={trim.trimestre} className="border-t">
                        <td className="px-3 py-2 font-medium">T{trim.trimestre}</td>
                        <td className="px-3 py-2 text-right">{formatMoney(trim.baseImponibleEmitidas)}</td>
                        <td className="px-3 py-2 text-right">{formatMoney(trim.baseImponibleRecibidas)}</td>
                        <td className="px-3 py-2 text-right text-green-600">{formatMoney(trim.ivaRepercutido)}</td>
                        <td className="px-3 py-2 text-right text-red-600">{formatMoney(trim.ivaSoportado)}</td>
                        <td className={`px-3 py-2 text-right font-medium ${trim.neto >= 0 ? 'text-red-600' : 'text-green-600'}`}>
                          {formatMoney(trim.neto)}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t-2 bg-muted/50 font-medium">
                      <td className="px-3 py-2">TOTAL</td>
                      <td className="px-3 py-2 text-right">{formatMoney(reporte.ivaPorTrimestre.reduce((s, trim) => s + trim.baseImponibleEmitidas, 0))}</td>
                      <td className="px-3 py-2 text-right">{formatMoney(reporte.ivaPorTrimestre.reduce((s, trim) => s + trim.baseImponibleRecibidas, 0))}</td>
                      <td className="px-3 py-2 text-right text-green-600">{formatMoney(reporte.resumenFiscal.ivaRepercutidoTotal)}</td>
                      <td className="px-3 py-2 text-right text-red-600">{formatMoney(reporte.resumenFiscal.ivaSoportadoTotal)}</td>
                      <td className={`px-3 py-2 text-right ${reporte.resumenFiscal.ivaNetoAnual >= 0 ? 'text-red-600' : 'text-green-600'}`}>
                        {formatMoney(reporte.resumenFiscal.ivaNetoAnual)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Retenciones soportadas */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('reporteAsesoria.retencionesSoportadas')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.totalRetenciones')}</p>
                  <p className="text-2xl font-bold mt-1">{formatMoney(reporte.retencionesSoportadas.totalRetenciones)}</p>
                </div>
                <div className="rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.facturasConRetencion')}</p>
                  <p className="text-2xl font-bold mt-1">{reporte.retencionesSoportadas.numFacturasConRetencion}</p>
                </div>
                {reporte.retencionesSoportadas.detallePorTrimestre.map(d => (
                  <div key={d.trimestre} className="rounded-lg border p-4">
                    <p className="text-xs text-muted-foreground uppercase tracking-wider">{t('reporteAsesoria.retencionesT').replace('{n}', String(d.trimestre))}</p>
                    <p className="text-lg font-bold mt-1">{formatMoney(d.importe)}</p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Modelos presentados */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('reporteAsesoria.modelosPresentados')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">{t('reporteAsesoria.modeloCol')}</th>
                      <th className="px-3 py-2 text-left">{t('reporteAsesoria.nombreCol')}</th>
                      <th className="px-3 py-2 text-left">{t('reporteAsesoria.plazo')}</th>
                      <th className="px-3 py-2 text-center">{t('reporteAsesoria.estado')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reporte.modelosPresentados.map(m => (
                      <tr key={m.modelo} className="border-t">
                        <td className="px-3 py-2 font-medium">{m.modelo}</td>
                        <td className="px-3 py-2">{m.nombre}</td>
                        <td className="px-3 py-2 text-muted-foreground">{m.plazo}</td>
                        <td className="px-3 py-2 text-center">
                          {m.presentado ? (
                            <Badge variant="default" className="bg-green-100 text-green-800 border-green-200">
                              <CheckCircle2 className="mr-1 h-3 w-3" /> {t('reporteAsesoria.presentado')}
                            </Badge>
                          ) : (
                            <Badge variant="destructive">
                              <XCircle className="mr-1 h-3 w-3" /> {t('reporteAsesoria.pendiente')}
                            </Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Pagos fraccionados IRPF */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('reporteAsesoria.pagosFraccionados')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">{t('reporteAsesoria.trimestre')}</th>
                      <th className="px-3 py-2 text-right">{t('reporteAsesoria.baseImponible')}</th>
                      <th className="px-3 py-2 text-right">{t('reporteAsesoria.cuota')}</th>
                      <th className="px-3 py-2 text-center">{t('reporteAsesoria.estado')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reporte.pagosFraccionadosIRPF.map(p => (
                      <tr key={p.trimestre} className="border-t">
                        <td className="px-3 py-2 font-medium">T{p.trimestre}</td>
                        <td className="px-3 py-2 text-right">{formatMoney(p.base)}</td>
                        <td className="px-3 py-2 text-right font-bold">{formatMoney(p.cuota)}</td>
                        <td className="px-3 py-2 text-center">
                          {p.pagado ? (
                            <Badge variant="default" className="bg-green-100 text-green-800 border-green-200">{t('reporteAsesoria.pagado')}</Badge>
                          ) : (
                            <Badge variant="destructive">{t('reporteAsesoria.pendiente')}</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t-2 bg-muted/50 font-medium">
                      <td className="px-3 py-2">TOTAL</td>
                      <td className="px-3 py-2 text-right">{formatMoney(reporte.pagosFraccionadosIRPF.reduce((s, p) => s + p.base, 0))}</td>
                      <td className="px-3 py-2 text-right">{formatMoney(reporte.pagosFraccionadosIRPF.reduce((s, p) => s + p.cuota, 0))}</td>
                      <td className="px-3 py-2 text-center"></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Anexo A: Top gastos */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('reporteAsesoria.anexoA')}</CardTitle>
            </CardHeader>
            <CardContent>
              {reporte.anexos.topGastos.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">{t('reporteAsesoria.sinGastos')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left">#</th>
                        <th className="px-3 py-2 text-left">{t('reporteAsesoria.categoria')}</th>
                        <th className="px-3 py-2 text-right">{t('reporteAsesoria.totalCol')}</th>
                        <th className="px-3 py-2 text-right">{t('reporteAsesoria.pctTotal')}</th>
                        <th className="px-3 py-2 text-center">{t('reporteAsesoria.facturasCol')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reporte.anexos.topGastos.map((g, i) => (
                        <tr key={g.categoria} className="border-t">
                          <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                          <td className="px-3 py-2 font-medium">{g.categoria}</td>
                          <td className="px-3 py-2 text-right text-red-600">{formatMoney(g.total)}</td>
                          <td className="px-3 py-2 text-right">{formatPct(g.porcentaje)}</td>
                          <td className="px-3 py-2 text-center">{g.numFacturas}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Anexo B: Top clientes */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('reporteAsesoria.anexoB')}</CardTitle>
            </CardHeader>
            <CardContent>
              {reporte.anexos.topClientes.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">{t('reporteAsesoria.sinIngresos')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left">#</th>
                        <th className="px-3 py-2 text-left">{t('reporteAsesoria.cliente')}</th>
                        <th className="px-3 py-2 text-left">NIF</th>
                        <th className="px-3 py-2 text-right">{t('reporteAsesoria.totalFacturado')}</th>
                        <th className="px-3 py-2 text-center">{t('reporteAsesoria.facturasCol')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reporte.anexos.topClientes.map((c, i) => (
                        <tr key={c.cliente} className="border-t">
                          <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                          <td className="px-3 py-2 font-medium">{c.cliente}</td>
                          <td className="px-3 py-2 text-muted-foreground">{c.nif ?? '—'}</td>
                          <td className="px-3 py-2 text-right text-green-600">{formatMoney(c.total)}</td>
                          <td className="px-3 py-2 text-center">{c.numFacturas}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Footer */}
          <div className="text-center text-xs text-muted-foreground py-4 border-t">
            <p>{t('reporteAsesoria.pie')}</p>
          </div>
        </>
      )}
    </div>
  )
}
