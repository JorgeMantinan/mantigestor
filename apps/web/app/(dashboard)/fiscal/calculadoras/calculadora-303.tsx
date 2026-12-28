'use client'

import { useCallback, useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Calculator, TrendingDown, TrendingUp, RotateCcw, Zap, Loader2 } from 'lucide-react'
import { calcularModelo303 } from '@mantigestor/utils'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_MODELO_303 } from '@/lib/fiscal/guia-fiscal'
import { BotonPDF } from '@/components/boton-pdf'
import { generar303Automatico } from '@/lib/fiscal/auto-303'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { createClient } from '@/lib/supabase/client'
import { useLanguage } from '@/contexts/language-context'
import type { FacturaFiscalMinima } from '@mantigestor/utils'

const fEuropeo = (n: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n)

/** Construye facturas sintéticas a partir de base + IVA dados (en euros) para alimentar calcularModelo303 */
function construyeFacturas(
  base21: number, base10: number, base4: number,
  soportada21: number, soportada10: number, soportada4: number
): { ingresos: FacturaFiscalMinima[]; gastos: FacturaFiscalMinima[] } {
  const ingresos: FacturaFiscalMinima[] = []
  if (base21 > 0) ingresos.push({ tipo: 'ingreso', importe: base21, iva: 21, importeIva: base21 * 0.21, deducible: null })
  if (base10 > 0) ingresos.push({ tipo: 'ingreso', importe: base10, iva: 10, importeIva: base10 * 0.10, deducible: null })
  if (base4 > 0) ingresos.push({ tipo: 'ingreso', importe: base4, iva: 4, importeIva: base4 * 0.04, deducible: null })

  const gastos: FacturaFiscalMinima[] = []
  if (soportada21 > 0) gastos.push({ tipo: 'gasto', importe: soportada21, iva: 21, importeIva: soportada21 * 0.21, deducible: true })
  if (soportada10 > 0) gastos.push({ tipo: 'gasto', importe: soportada10, iva: 10, importeIva: soportada10 * 0.10, deducible: true })
  if (soportada4 > 0) gastos.push({ tipo: 'gasto', importe: soportada4, iva: 4, importeIva: soportada4 * 0.04, deducible: true })

  return { ingresos, gastos }
}

interface Props {
  taxYear?: number
  datosIniciales?: {
    base21?: number; base10?: number; base4?: number
    baseSop21?: number; baseSop10?: number; baseSop4?: number
  }
}

const TRIMESTRE_ACTUAL = Math.ceil((new Date().getMonth() + 1) / 3) as 1 | 2 | 3 | 4

export function Calculadora303({ taxYear = 2026, datosIniciales }: Props) {
  const { t } = useLanguage()
  const [trimestre, setTrimestre] = useState<'1' | '2' | '3' | '4'>(String(TRIMESTRE_ACTUAL) as '1' | '2' | '3' | '4')
  const [base21, setBase21] = useState(datosIniciales?.base21 != null ? String(datosIniciales.base21) : '')
  const [base10, setBase10] = useState(datosIniciales?.base10 != null ? String(datosIniciales.base10) : '')
  const [base4, setBase4] = useState(datosIniciales?.base4 != null ? String(datosIniciales.base4) : '')
  const [sop21, setSop21] = useState(datosIniciales?.baseSop21 != null ? String(datosIniciales.baseSop21) : '')
  const [sop10, setSop10] = useState(datosIniciales?.baseSop10 != null ? String(datosIniciales.baseSop10) : '')
  const [sop4, setSop4] = useState(datosIniciales?.baseSop4 != null ? String(datosIniciales.baseSop4) : '')
  const [compensacion, setCompensacion] = useState('')
  const [generando, setGenerando] = useState(false)
  const [mensajeAuto, setMensajeAuto] = useState<string | null>(null)
  const [mensajeEsError, setMensajeEsError] = useState(false)
  const { perfilActivoId } = usePersonaActiva()

  const handleGenerarAutomatico = useCallback(async () => {
    try {
      setGenerando(true)
      setMensajeAuto(null)
      setMensajeEsError(false)

      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { setMensajeAuto(t('calculadora303.msgSinUsuario')); setMensajeEsError(true); return }

      let perfilId = perfilActivoId || user.id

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

      const resultado = await generar303Automatico(perfilId, Number(trimestre) as 1 | 2 | 3 | 4, taxYear)

      if (!resultado) {
        setMensajeAuto(t('calculadora303.msgSinFacturas'))
        setMensajeEsError(true)
        return
      }

      setBase21(String(resultado.base21 / 100))
      setBase10(String(resultado.base10 / 100))
      setBase4(String(resultado.base4 / 100))
      setSop21(String(resultado.baseSoportada21 / 100))
      setSop10(String(resultado.baseSoportada10 / 100))
      setSop4(String(resultado.baseSoportada4 / 100))
      setMensajeAuto(
        t('calculadora303.msgAutoGenerado')
          .replace('{facturas}', String(resultado.totalFacturas))
          .replace('{ingresos}', fEuropeo(resultado.totalIngresos / 100))
          .replace('{gastos}', fEuropeo(resultado.totalGastos / 100))
      )
    } catch {
      setMensajeAuto(t('calculadora303.msgErrorGenerar'))
      setMensajeEsError(true)
    } finally {
      setGenerando(false)
    }
  }, [perfilActivoId, trimestre, taxYear, t])

  const resultado = useMemo(() => {
    const { ingresos, gastos } = construyeFacturas(
      parseFloat(base21) || 0,
      parseFloat(base10) || 0,
      parseFloat(base4) || 0,
      parseFloat(sop21) || 0,
      parseFloat(sop10) || 0,
      parseFloat(sop4) || 0
    )
    const facturas = [...ingresos, ...gastos]
    return calcularModelo303(facturas, Number(trimestre) as 1 | 2 | 3 | 4, (parseFloat(compensacion) || 0) * -1)
  }, [base21, base10, base4, sop21, sop10, sop4, compensacion, trimestre])

  const hasData = parseFloat(base21) > 0 || parseFloat(base10) > 0 || parseFloat(base4) > 0 || parseFloat(sop21) > 0 || parseFloat(sop10) > 0 || parseFloat(sop4) > 0

  return (
    <div id="pdf-modelo-303" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <BotonPDF elementId="pdf-modelo-303" filename="modelo-303" />
        <Button
          variant="outline"
          size="sm"
          onClick={handleGenerarAutomatico}
          disabled={generando}
        >
          {generando ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Zap className="mr-1.5 h-4 w-4" aria-hidden="true" />
          )}
          {generando ? t('trimestres.modelosGenerando') : t('calculadora303.btnGenerar')}
        </Button>
      </div>
      {mensajeAuto && (
        <p className={`text-sm ${mensajeEsError ? 'text-destructive' : 'text-muted-foreground'}`}>
          {mensajeAuto}
        </p>
      )}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Calculator className="h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <CardTitle>{t('calculadora303.titulo').replace('{year}', String(taxYear))}</CardTitle>
              <CardDescription>
                {t('calculadora303.descripcion')}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <LabelConAyuda htmlFor="s303-trimestre" ayuda={GUIA_MODELO_303.trimestre}>{t('documentosTipo.trimestre')}</LabelConAyuda>
            <select
              id="s303-trimestre"
              value={trimestre}
              onChange={e => setTrimestre(e.target.value as '1' | '2' | '3' | '4')}
              className="mt-2 flex h-10 w-full max-w-xs rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="1">{t('calculadora303.opcionT1')}</option>
              <option value="2">{t('calculadora303.opcionT2')}</option>
              <option value="3">{t('calculadora303.opcionT3')}</option>
              <option value="4">{t('calculadora303.opcionT4')}</option>
            </select>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <p className="text-sm font-medium">{t('calculadora303.ivaRepercutido')}</p>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="s303-base21" ayuda={GUIA_MODELO_303.baseRepercutida}>{t('calculadora303.baseImponible').replace('{tipo}', '21')}</LabelConAyuda>
                <Input id="s303-base21" type="number" min="0" step="0.01" placeholder="0.00" value={base21} onChange={e => setBase21(e.target.value)} />
              </div>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="s303-base10">{t('calculadora303.baseImponible').replace('{tipo}', '10')}</LabelConAyuda>
                <Input id="s303-base10" type="number" min="0" step="0.01" placeholder="0.00" value={base10} onChange={e => setBase10(e.target.value)} />
              </div>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="s303-base4">{t('calculadora303.baseImponible').replace('{tipo}', '4')}</LabelConAyuda>
                <Input id="s303-base4" type="number" min="0" step="0.01" placeholder="0.00" value={base4} onChange={e => setBase4(e.target.value)} />
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium">{t('calculadora303.ivaSoportado')}</p>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="s303-sop21" ayuda={GUIA_MODELO_303.baseSoportada}>{t('calculadora303.baseDeducible').replace('{tipo}', '21')}</LabelConAyuda>
                <Input id="s303-sop21" type="number" min="0" step="0.01" placeholder="0.00" value={sop21} onChange={e => setSop21(e.target.value)} />
              </div>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="s303-sop10">{t('calculadora303.baseDeducible').replace('{tipo}', '10')}</LabelConAyuda>
                <Input id="s303-sop10" type="number" min="0" step="0.01" placeholder="0.00" value={sop10} onChange={e => setSop10(e.target.value)} />
              </div>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="s303-sop4">{t('calculadora303.baseDeducible').replace('{tipo}', '4')}</LabelConAyuda>
                <Input id="s303-sop4" type="number" min="0" step="0.01" placeholder="0.00" value={sop4} onChange={e => setSop4(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="max-w-xs space-y-2">
            <LabelConAyuda htmlFor="s303-comp" ayuda={GUIA_MODELO_303.compensacion}>
              {t('calculadora303.compensacion')}
            </LabelConAyuda>
            <Input id="s303-comp" type="number" min="0" step="0.01" placeholder="0.00" value={compensacion} onChange={e => setCompensacion(e.target.value)} />
          </div>

          {hasData && (
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora303.cuotaRepercutida')}</dt>
                <dd className="text-lg font-semibold text-green-600">{fEuropeo(resultado.totalCuotaRepercutida)}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora303.cuotaSoportada')}</dt>
                <dd className="text-lg font-semibold text-red-600">{fEuropeo(resultado.totalCuotaSoportada)}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora303.resultadoLiquidacion')}</dt>
                <dd className="text-lg font-semibold">{fEuropeo(resultado.resultadoLiquidacion)}</dd>
              </div>
              <div
                className={`rounded-lg border p-3 ${
                  resultado.aIngresar > 0
                    ? 'border-amber-500/50 bg-amber-500/5'
                    : resultado.aDevolver > 0 || resultado.aCompensar > 0
                    ? 'border-green-500/50 bg-green-500/5'
                    : ''
                }`}
              >
                <dt className="text-xs text-muted-foreground">
                  {resultado.aIngresar > 0
                    ? t('renta.aIngresarCsv')
                    : resultado.aDevolver > 0
                    ? t('renta.aDevolverLabel')
                    : resultado.aCompensar > 0
                    ? t('dashboard.aCompensar')
                    : t('fiscal.resultado')}
                </dt>
                <dd
                  className={`text-lg font-bold flex items-center gap-1 ${
                    resultado.aIngresar > 0 ? 'text-amber-600' : resultado.aDevolver > 0 ? 'text-green-600' : ''
                  }`}
                >
                  {resultado.aIngresar > 0 ? (
                    <><TrendingUp className="h-4 w-4" aria-hidden="true" />{fEuropeo(resultado.aIngresar)}</>
                  ) : resultado.aDevolver > 0 ? (
                    <><TrendingDown className="h-4 w-4" aria-hidden="true" />{fEuropeo(resultado.aDevolver)}</>
                  ) : resultado.aCompensar > 0 ? (
                    <><RotateCcw className="h-4 w-4" aria-hidden="true" />{fEuropeo(resultado.aCompensar)}</>
                  ) : (
                    fEuropeo(0)
                  )}
                </dd>
              </div>
            </dl>
          )}

          {!hasData && (
            <p className="text-sm text-muted-foreground flex items-center gap-2">
              <Calculator className="h-4 w-4" aria-hidden="true" />
              {t('calculadora303.vacio')}
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            {t('calculadora303.notaFinal')}
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
