'use client'

import { useMemo, useState, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Calculator, TrendingUp, Database } from 'lucide-react'
import { calcularModelo130, pagosFraccionados130 } from '@mantigestor/utils'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_MODELO_130 } from '@/lib/fiscal/guia-fiscal'
import { BotonPDF } from '@/components/boton-pdf'
import { generar130Automatico } from '@/lib/fiscal/auto-130'
import { createClient } from '@/lib/supabase/client'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { useLanguage } from '@/contexts/language-context'

const fEuropeo = (n: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n)

interface Props {
  taxYear?: number
  datosIniciales?: { ingresos?: number; gastos?: number; retenciones?: number; pagosAnteriores?: number }
}

export function Calculadora130({ taxYear = 2026, datosIniciales }: Props) {
  const { t } = useLanguage()
  const [ingresos, setIngresos] = useState(datosIniciales?.ingresos != null ? String(datosIniciales.ingresos) : '')
  const [gastos, setGastos] = useState(datosIniciales?.gastos != null ? String(datosIniciales.gastos) : '')
  const [pagosAnteriores, setPagosAnteriores] = useState(datosIniciales?.pagosAnteriores != null ? String(datosIniciales.pagosAnteriores) : '')
  const [retenciones, setRetenciones] = useState(datosIniciales?.retenciones != null ? String(datosIniciales.retenciones) : '')
  const [previos, setPrevios] = useState('')
  const [vivienda, setVivienda] = useState(false)

  const [trim1, setTrim1] = useState('')
  const [trim2, setTrim2] = useState('')
  const [trim3, setTrim3] = useState('')
  const [trim4, setTrim4] = useState('')
  const [cargando, setCargando] = useState(false)
  const [trimestre, setTrimestre] = useState<1 | 2 | 3 | 4>(1)
  const { perfilActivoId } = usePersonaActiva()

  const cargarDatosReales = useCallback(async () => {
    setCargando(true)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      let perfilId: string | null = null
      if (perfilActivoId) {
        const { data: perfil } = await supabase
          .from('perfiles')
          .select('id')
          .eq('id', perfilActivoId)
          .single()
        if (perfil) perfilId = perfil.id
      } else {
        const { data: perfil } = await supabase
          .from('perfiles')
          .select('id')
          .eq('userId', user.id)
          .single()
        if (perfil) perfilId = perfil.id
      }
      if (!perfilId) return

      const resultado = await generar130Automatico(perfilId, trimestre, taxYear)
      if (!resultado) return
      setIngresos(String(resultado.ingresos))
      setGastos(String(resultado.gastos))
      setRetenciones(String(resultado.retenciones))
    } catch {
      // silently fail
    } finally {
      setCargando(false)
    }
  }, [taxYear, perfilActivoId, trimestre])

  const resultado = useMemo(
    () =>
      calcularModelo130(
        parseFloat(ingresos) || 0,
        parseFloat(gastos) || 0,
        parseFloat(pagosAnteriores) || 0,
        parseFloat(retenciones) || 0,
        {
          rendimientosPreviosAnuales: previos !== '' ? parseFloat(previos) || 0 : undefined,
          deduccionVivienda: vivienda,
        }
      ),
    [ingresos, gastos, pagosAnteriores, retenciones, previos, vivienda]
  )

  const secuencia = useMemo(() => {
    const beneficios = [trim1, trim2, trim3, trim4].map(v => parseFloat(v) || 0)
    return pagosFraccionados130(beneficios)
  }, [trim1, trim2, trim3, trim4])

  const hasData = parseFloat(ingresos) > 0 || parseFloat(trim1) > 0

  return (
    <div id="pdf-modelo-130" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-130" filename="modelo-130" />
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calculator className="h-5 w-5 text-primary" aria-hidden="true" />
              <div>
                <CardTitle>{t('calculadora130.titulo').replace('{year}', String(taxYear))}</CardTitle>
                <CardDescription>
                  {t('calculadora130.descripcion')}
                </CardDescription>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void cargarDatosReales()}
              disabled={cargando}
            >
              <Database className="mr-1 h-3 w-3" aria-hidden="true" />
              {cargando ? t('common.loading') : t('calculadora130.cargarDatos')}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Trimestre selector */}
          <div className="flex gap-2">
            {([1, 2, 3, 4] as const).map(n => (
              <Button
                key={n}
                type="button"
                size="sm"
                variant={trimestre === n ? 'secondary' : 'outline'}
                onClick={() => setTrimestre(n)}
              >
                {t('calculadora130.trimestre').replace('{n}', String(n))}
              </Button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <LabelConAyuda htmlFor="s130-ingresos" ayuda={GUIA_MODELO_130.ingresos}>{t('calculadora130.ingresosAcumulados')}</LabelConAyuda>
              <Input id="s130-ingresos" type="number" min="0" step="0.01" placeholder="0.00" value={ingresos} onChange={e => setIngresos(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="s130-gastos" ayuda={GUIA_MODELO_130.gastos}>{t('calculadora130.gastosAcumulados')}</LabelConAyuda>
              <Input id="s130-gastos" type="number" min="0" step="0.01" placeholder="0.00" value={gastos} onChange={e => setGastos(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="s130-pagos" ayuda={GUIA_MODELO_130.pagosAnteriores}>{t('calculadora130.pagosFraccionados')}</LabelConAyuda>
              <Input id="s130-pagos" type="number" min="0" step="0.01" placeholder="0.00" value={pagosAnteriores} onChange={e => setPagosAnteriores(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="s130-retenciones">{t('calculadora130.retencionesNomina')}</LabelConAyuda>
              <Input id="s130-retenciones" type="number" min="0" step="0.01" placeholder="0.00" value={retenciones} onChange={e => setRetenciones(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="s130-previos">{t('calculadora130.rendimientosPrevios')}</LabelConAyuda>
              <Input id="s130-previos" type="number" min="0" step="0.01" placeholder="0.00" value={previos} onChange={e => setPrevios(e.target.value)} />
              <p className="text-xs text-muted-foreground">
                {t('calculadora130.ayudaMinoracion')}
              </p>
            </div>
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={vivienda}
              onChange={e => setVivienda(e.target.checked)}
            />
            <span>
              {t('calculadora130.checkVivienda')}
            </span>
          </label>

          {hasData && (
            <dl className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora130.rendimientoNeto')}</dt>
                <dd className="text-lg font-semibold">{fEuropeo(resultado.rendimientoNeto)}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora130.cuotaIntegra')}</dt>
                <dd className="text-lg font-semibold">{fEuropeo(resultado.cuotaIntegra)}</dd>
              </div>
              {resultado.minoracionOficial > 0 && (
                <div className="rounded-lg border p-3">
                  <dt className="text-xs text-muted-foreground">{t('calculadora130.minoracionPrevios')}</dt>
                  <dd className="text-lg font-semibold text-green-600">−{fEuropeo(resultado.minoracionOficial)}</dd>
                </div>
              )}
              {resultado.deduccionVivienda > 0 && (
                <div className="rounded-lg border p-3">
                  <dt className="text-xs text-muted-foreground">{t('calculadora130.deduccionVivienda')}</dt>
                  <dd className="text-lg font-semibold text-green-600">−{fEuropeo(resultado.deduccionVivienda)}</dd>
                </div>
              )}
              <div className={`rounded-lg border p-3 ${resultado.aIngresar > 0 ? 'border-amber-500/50 bg-amber-500/5' : 'border-green-500/50 bg-green-500/5'}`}>
                <dt className="text-xs text-muted-foreground">{resultado.aIngresar > 0 ? t('calculadora130.aIngresar') : t('calculadora130.cuotaCubierta')}</dt>
                <dd className={`text-lg font-bold flex items-center gap-1 ${resultado.aIngresar > 0 ? 'text-amber-600' : 'text-green-600'}`}>
                  {resultado.aIngresar > 0 ? (
                    <><TrendingUp className="h-4 w-4" aria-hidden="true" />{fEuropeo(resultado.aIngresar)}</>
                  ) : (
                    fEuropeo(0)
                  )}
                </dd>
              </div>
            </dl>
          )}

          <div className="space-y-3">
            <p className="text-sm font-medium">{t('calculadora130.secuenciaTitulo')}</p>
            <div className="grid gap-2 sm:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor="s130-t1" className="text-xs text-muted-foreground">{t('calculadora130.etiquetaTrimestre').replace('{n}', '1')}</label>
                <Input id="s130-t1" type="number" step="0.01" placeholder="0.00" value={trim1} onChange={e => setTrim1(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label htmlFor="s130-t2" className="text-xs text-muted-foreground">{t('calculadora130.etiquetaTrimestre').replace('{n}', '2')}</label>
                <Input id="s130-t2" type="number" step="0.01" placeholder="0.00" value={trim2} onChange={e => setTrim2(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label htmlFor="s130-t3" className="text-xs text-muted-foreground">{t('calculadora130.etiquetaTrimestre').replace('{n}', '3')}</label>
                <Input id="s130-t3" type="number" step="0.01" placeholder="0.00" value={trim3} onChange={e => setTrim3(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label htmlFor="s130-t4" className="text-xs text-muted-foreground">{t('calculadora130.etiquetaTrimestre').replace('{n}', '4')}</label>
                <Input id="s130-t4" type="number" step="0.01" placeholder="0.00" value={trim4} onChange={e => setTrim4(e.target.value)} />
              </div>
            </div>

            {secuencia.some(f => f.beneficioAcumulado > 0 || f.aIngresar > 0) && (
              <div className="rounded-lg border overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-3 py-2 text-left font-medium">{t('calculadora130.cabTrimestre')}</th>
                      <th className="px-3 py-2 text-right font-medium">{t('calculadora130.cabBeneficio')}</th>
                      <th className="px-3 py-2 text-right font-medium">{t('calculadora130.cabCuota')}</th>
                      <th className="px-3 py-2 text-right font-medium">{t('calculadora130.cabAIngresar')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {secuencia.map(f => (
                      <tr key={f.trimestre} className="border-b">
                        <td className="px-3 py-2 font-medium">{t('calculadora130.etiquetaPeriodo').replace('{n}', String(f.trimestre))}</td>
                        <td className="px-3 py-2 text-right">{fEuropeo(f.beneficioAcumulado)}</td>
                        <td className="px-3 py-2 text-right">{fEuropeo(f.cuotaAcumulada)}</td>
                        <td className="px-3 py-2 text-right font-semibold text-amber-600">{fEuropeo(f.aIngresar)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              {t('calculadora130.notaFinal')}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
