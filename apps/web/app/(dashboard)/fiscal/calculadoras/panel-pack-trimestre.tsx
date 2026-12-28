'use client'

import { useState, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Package, Download, RefreshCw, AlertTriangle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { calcularModelo303, type ResultadoModelo303 } from '@mantigestor/utils'
import { BotonPDF } from '@/components/boton-pdf'
import { useLanguage } from '@/contexts/language-context'

const selectCls =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50'

interface FacturaFila {
  tipo: 'ingreso' | 'gasto'
  importe: number
  importeIva: number
  iva: number
  deducible: boolean | null
  fechaEmision: string
}

const formatMoneyCents = (cents: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100)

interface Props {
  taxYear: number
}

export function PanelPackTrimestre({ taxYear }: Props) {
  const { t } = useLanguage()
  const [trimestre, setTrimestre] = useState<'1' | '2' | '3' | '4'>('3')
  const [loading, setLoading] = useState(false)
  const [resultado, setResultado] = useState<ResultadoModelo303 | null>(null)
  const [nIngresos, setNIngresos] = useState(0)
  const [nGastos, setNGastos] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const calcular = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const trim = parseInt(trimestre, 10) as 1 | 2 | 3 | 4
      const mesIni = (trim - 1) * 3
      const desde = new Date(taxYear, mesIni, 1)
      const hasta = new Date(taxYear, mesIni + 3, 1)

      const { data: facturas } = await supabase
        .from('facturas')
        .select('*')
        .eq('perfilId', user.id)
        .gte('fechaEmision', desde.toISOString().slice(0, 10))
        .lt('fechaEmision', hasta.toISOString().slice(0, 10))

      const arr = (facturas ?? []) as unknown as FacturaFila[]
      const res = calcularModelo303(
        arr.map(f => ({ tipo: f.tipo, importe: f.importe, iva: f.iva, importeIva: f.importeIva, deducible: f.deducible })),
        trim
      )
      setResultado(res)
      setNIngresos(arr.filter(f => f.tipo === 'ingreso').length)
      setNGastos(arr.filter(f => f.tipo === 'gasto').length)
    } catch {
      setError(t('packTrimestre.errorCargar'))
    } finally {
      setLoading(false)
    }
  }, [trimestre, taxYear, t])

  useEffect(() => { void calcular() }, [calcular])

  const exportarCsv = () => {
    if (!resultado) return
    const filas: string[][] = [
      [t('packTrimestre.csvTitulo'), t('packTrimestre.csvPeriodo').replace('{trimestre}', trimestre).replace('{year}', String(taxYear))],
      ['', ''],
      [t('packTrimestre.csvIvaRepercutido21'), ''],
      [t('packTrimestre.csvBaseRepercutida21'), formatMoneyCents(resultado.baseImponibleRepercutida)],
      [t('packTrimestre.csvCuotaRepercutida21'), formatMoneyCents(resultado.cuotaRepercutida)],
      [t('packTrimestre.csvIvaRepercutido10'), ''],
      [t('packTrimestre.csvBaseRepercutida10'), formatMoneyCents(resultado.baseImponibleRepercutida10)],
      [t('packTrimestre.csvCuotaRepercutida10'), formatMoneyCents(resultado.cuotaRepercutida10)],
      [t('packTrimestre.csvTotalRepercutido'), formatMoneyCents(resultado.totalCuotaRepercutida)],
      ['', ''],
      [t('packTrimestre.csvIvaSoportadoDeducible'), ''],
      [t('packTrimestre.baseSoportada'), formatMoneyCents(resultado.baseImponibleSoportada)],
      [t('packTrimestre.csvTotalSoportado'), formatMoneyCents(resultado.totalCuotaSoportada)],
      ['', ''],
      [t('packTrimestre.compensacionAplicada'), formatMoneyCents(resultado.compensacionAplicada)],
      [t('renta.aIngresarCsv'), formatMoneyCents(resultado.aIngresar)],
      [t('renta.aDevolverLabel'), formatMoneyCents(resultado.aDevolver)],
      [t('dashboard.aCompensar'), formatMoneyCents(resultado.aCompensar)],
      ['', ''],
      [t('packTrimestre.csvFacturasTrimestre'), ''],
      [t('dashboard.ingresos'), String(nIngresos)],
      [t('dashboard.gastos'), String(nGastos)],
    ]
    const csv = '\uFEFF' + filas.map(f => f.map(c => `"${c}"`).join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `pack-trimestre-${taxYear}-T${trimestre}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div id="pdf-pack-trimestre" className="space-y-3">
      <BotonPDF elementId="pdf-pack-trimestre" filename={`pack-trimestre-${taxYear}-T${trimestre}`} />
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Package className="h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <CardTitle>{t('packTrimestre.titulo')}</CardTitle>
              <CardDescription>
                {t('packTrimestre.descripcion')}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">{t('documentosTipo.trimestre')}</p>
              <select
                className={selectCls}
                value={trimestre}
                onChange={e => setTrimestre(e.target.value as '1' | '2' | '3' | '4')}
              >
                <option value="1">{t('packTrimestre.opcionT1')}</option>
                <option value="2">{t('packTrimestre.opcionT2')}</option>
                <option value="3">{t('packTrimestre.opcionT3')}</option>
                <option value="4">{t('packTrimestre.opcionT4')}</option>
              </select>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => void calcular()} disabled={loading}>
              {loading ? <RefreshCw className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" /> : <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />}
              {t('trimestres.recalcular')}
            </Button>
            {resultado && (
              <Button type="button" size="sm" variant="outline" onClick={exportarCsv}>
                <Download className="mr-1 h-3 w-3" aria-hidden="true" /> CSV
              </Button>
            )}
          </div>

          {error && (
            <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2 text-xs text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}

          {resultado && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{t('informes.ivaRepercutido')}</p>
                  <p className="text-lg font-bold text-green-600">{formatMoneyCents(resultado.totalCuotaRepercutida)}</p>
                  <p className="text-xs text-muted-foreground">{t('packTrimestre.facturasIngreso').replace('{n}', String(nIngresos))}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{t('packTrimestre.ivaSoportadoDeducible')}</p>
                  <p className="text-lg font-bold text-red-600">{formatMoneyCents(resultado.totalCuotaSoportada)}</p>
                  <p className="text-xs text-muted-foreground">{t('packTrimestre.facturasGasto').replace('{n}', String(nGastos))}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{t('packTrimestre.baseRepercutida')}</p>
                  <p className="text-lg font-semibold">{formatMoneyCents(resultado.baseImponibleRepercutida + resultado.baseImponibleRepercutida10)}</p>
                </div>
                <div className="rounded-lg border border-primary/50 bg-primary/5 p-3">
                  <p className="text-xs text-muted-foreground">{t('fiscal.resultado')}</p>
                  <p className={`text-lg font-bold ${resultado.aIngresar > 0 ? 'text-red-600' : 'text-green-600'}`}>
                    {resultado.aIngresar > 0
                      ? t('packTrimestre.resultadoAIngresar').replace('{importe}', formatMoneyCents(resultado.aIngresar))
                      : resultado.aDevolver > 0
                        ? t('packTrimestre.resultadoADevolver').replace('{importe}', formatMoneyCents(resultado.aDevolver))
                        : resultado.aCompensar > 0
                          ? t('packTrimestre.resultadoACompensar').replace('{importe}', formatMoneyCents(resultado.aCompensar))
                          : t('packTrimestre.sinResultado')}
                  </p>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">{t('conciliacion.concepto')}</th>
                      <th className="px-3 py-2 text-right">{t('conciliacion.importe')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t"><td className="px-3 py-2">{t('packTrimestre.baseIva21')}</td><td className="px-3 py-2 text-right">{formatMoneyCents(resultado.baseImponibleRepercutida)}</td></tr>
                    <tr className="border-t"><td className="px-3 py-2">{t('packTrimestre.cuotaIva21')}</td><td className="px-3 py-2 text-right text-green-600">{formatMoneyCents(resultado.cuotaRepercutida)}</td></tr>
                    <tr className="border-t"><td className="px-3 py-2">{t('packTrimestre.baseIva10')}</td><td className="px-3 py-2 text-right">{formatMoneyCents(resultado.baseImponibleRepercutida10)}</td></tr>
                    <tr className="border-t"><td className="px-3 py-2">{t('packTrimestre.cuotaIva10')}</td><td className="px-3 py-2 text-right text-green-600">{formatMoneyCents(resultado.cuotaRepercutida10)}</td></tr>
                    <tr className="border-t"><td className="px-3 py-2">{t('packTrimestre.baseSoportada')}</td><td className="px-3 py-2 text-right">{formatMoneyCents(resultado.baseImponibleSoportada)}</td></tr>
                    <tr className="border-t"><td className="px-3 py-2">{t('packTrimestre.cuotaSoportada')}</td><td className="px-3 py-2 text-right text-red-600">{formatMoneyCents(resultado.totalCuotaSoportada)}</td></tr>
                    {resultado.compensacionAplicada > 0 && (
                      <tr className="border-t"><td className="px-3 py-2">{t('packTrimestre.compensacionAplicada')}</td><td className="px-3 py-2 text-right text-green-600">−{formatMoneyCents(resultado.compensacionAplicada)}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <p className="text-xs text-muted-foreground">
                {t('packTrimestre.notaFinal').replace('{year}', String(taxYear))}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
