'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Calculator, TrendingDown, TrendingUp } from 'lucide-react'
import { calcularModelo100 } from '@mantigestor/utils'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_MODELO_100 } from '@/lib/fiscal/guia-fiscal'
import { BotonPDF } from '@/components/boton-pdf'
import { eur } from './types'
import { useLanguage } from '@/contexts/language-context'

const eurosACentimos = (v: string): number => Math.round((parseFloat(v) || 0) * 100)

type EscalaTramos = Array<{ desde: number; hasta: number | null; tipo: number }>

export function CalculadoraModelo100(
  {
    datosIniciales,
    escalaEstatal,
    escalaAutonomica,
  }: {
    datosIniciales?: { baseGeneral?: number; pagosFraccionados?: number }
    escalaEstatal?: EscalaTramos
    escalaAutonomica?: EscalaTramos | null
  } = {}
) {
  const { t } = useLanguage()
  const [baseGeneral, setBaseGeneral] = useState(datosIniciales?.baseGeneral != null ? String(datosIniciales.baseGeneral) : '')
  const [baseAhorro, setBaseAhorro] = useState('')
  const [reduccionTrabajo, setReduccionTrabajo] = useState('')
  const [reduccionAhorro, setReduccionAhorro] = useState('')
  const [minimoPersonal, setMinimoPersonal] = useState('')
  const [deduccionesAutonomicas, setDeduccionesAutonomicas] = useState('')
  const [pagosFraccionados, setPagosFraccionados] = useState(datosIniciales?.pagosFraccionados != null ? String(datosIniciales.pagosFraccionados) : '')
  const [retenciones, setRetenciones] = useState('')
  const [dividendosIRPF, setDividendosIRPF] = useState('')

  const resultado = useMemo(() =>
    calcularModelo100({
      escalaEstatal,
      escalaAutonomica,
      baseImponibleGeneral: eurosACentimos(baseGeneral),
      baseImponibleAhorro: eurosACentimos(baseAhorro),
      reduccionTrabajo: eurosACentimos(reduccionTrabajo),
      reduccionAhorro: eurosACentimos(reduccionAhorro),
      minimoPersonalFamiliar: eurosACentimos(minimoPersonal),
      deduccionesAutonomicas: eurosACentimos(deduccionesAutonomicas),
      pagosFraccionados: eurosACentimos(pagosFraccionados),
      retenciones: eurosACentimos(retenciones),
      dividendosIRPF: eurosACentimos(dividendosIRPF),
    }),
    [escalaEstatal, escalaAutonomica, baseGeneral, baseAhorro, reduccionTrabajo, reduccionAhorro, minimoPersonal, deduccionesAutonomicas, pagosFraccionados, retenciones, dividendosIRPF]
  )

  const hasData = parseFloat(baseGeneral) > 0 || parseFloat(baseAhorro) > 0

  return (
    <div id="pdf-modelo-100" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-100" filename="modelo-100" />
      <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Calculator className="h-5 w-5 text-primary" aria-hidden="true" />
          <div>
            <CardTitle>{t('calculadora100.titulo')}</CardTitle>
            <CardDescription>
              {t('calculadora100.descripcion')}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <p className="text-sm font-medium">{t('calculadora100.seccionRentas')}</p>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-base-general" ayuda={GUIA_MODELO_100.baseImponible}>{t('calculadora100.baseGeneral')}</LabelConAyuda>
              <Input id="m100-base-general" type="number" min="0" step="0.01" placeholder="25000" value={baseGeneral} onChange={e => setBaseGeneral(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-base-ahorro">{t('calculadora100.baseAhorro')}</LabelConAyuda>
              <Input id="m100-base-ahorro" type="number" min="0" step="0.01" placeholder="0" value={baseAhorro} onChange={e => setBaseAhorro(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-red-trabajo">{t('calculadora100.reduccionTrabajo')}</LabelConAyuda>
              <Input id="m100-red-trabajo" type="number" min="0" step="0.01" placeholder="0" value={reduccionTrabajo} onChange={e => setReduccionTrabajo(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-red-ahorro">{t('calculadora100.reduccionAhorro')}</LabelConAyuda>
              <Input id="m100-red-ahorro" type="number" min="0" step="0.01" placeholder="0" value={reduccionAhorro} onChange={e => setReduccionAhorro(e.target.value)} />
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium">{t('calculadora100.seccionDeducciones')}</p>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-minimo">{t('calculadora100.minimoPersonal')}</LabelConAyuda>
              <Input id="m100-minimo" type="number" min="0" step="0.01" placeholder="5550" value={minimoPersonal} onChange={e => setMinimoPersonal(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-deducciones">{t('calculadora100.deduccionesAutonomicas')}</LabelConAyuda>
              <Input id="m100-deducciones" type="number" min="0" step="0.01" placeholder="0" value={deduccionesAutonomicas} onChange={e => setDeduccionesAutonomicas(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-pagos" ayuda={GUIA_MODELO_100.pagosACuenta}>{t('calculadora100.pagosFraccionados')}</LabelConAyuda>
              <Input id="m100-pagos" type="number" min="0" step="0.01" placeholder="0" value={pagosFraccionados} onChange={e => setPagosFraccionados(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-retenciones">{t('calculadora100.retenciones')}</LabelConAyuda>
              <Input id="m100-retenciones" type="number" min="0" step="0.01" placeholder="0" value={retenciones} onChange={e => setRetenciones(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m100-dividendos">{t('calculadora100.dividendos')}</LabelConAyuda>
              <Input id="m100-dividendos" type="number" min="0" step="0.01" placeholder="0" value={dividendosIRPF} onChange={e => setDividendosIRPF(e.target.value)} />
            </div>
          </div>
        </div>

        {hasData && (
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadora100.resBaseGeneral')}</dt>
              <dd className="text-lg font-semibold">{eur(resultado.baseImponibleGeneral)}</dd>
            </div>
            {resultado.baseImponibleAhorro > 0 && (
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora100.resBaseAhorro')}</dt>
                <dd className="text-lg font-semibold">{eur(resultado.baseImponibleAhorro)}</dd>
              </div>
            )}
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadora100.resCuotaIntegra')}</dt>
              <dd className="text-lg font-semibold">{eur(resultado.cuotaIntegra)}</dd>
            </div>
            {resultado.cuotaAhorro > 0 && (
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora100.resCuotaAhorro')}</dt>
                <dd className="text-lg font-semibold">{eur(resultado.cuotaAhorro)}</dd>
              </div>
            )}
            {resultado.deducciones > 0 && (
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora100.resDeducciones')}</dt>
                <dd className="text-lg font-semibold text-green-600">{eur(resultado.deducciones)}</dd>
              </div>
            )}
            <div className="rounded-lg border border-primary/50 bg-primary/5 p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadora100.resCuotaLiquida')}</dt>
              <dd className="text-lg font-bold text-primary">{eur(resultado.cuotaLiquida)}</dd>
            </div>
            <div className={`rounded-lg border p-3 ${resultado.aDevolver > 0 ? 'border-green-500/50 bg-green-500/5' : 'border-amber-500/50 bg-amber-500/5'}`}>
              <dt className="text-xs text-muted-foreground">
                {resultado.aDevolver > 0 ? t('calculadora100.resDevolucion') : t('calculadora100.resAIngresar')}
              </dt>
              <dd className={`text-lg font-bold ${resultado.aDevolver > 0 ? 'text-green-600' : 'text-amber-600'}`}>
                {resultado.aDevolver > 0 ? (
                  <span className="flex items-center gap-1"><TrendingDown className="h-4 w-4" aria-hidden="true" />{eur(resultado.aDevolver)}</span>
                ) : (
                  <span className="flex items-center gap-1"><TrendingUp className="h-4 w-4" aria-hidden="true" />{eur(resultado.aPagar)}</span>
                )}
              </dd>
            </div>
          </dl>
        )}

        {!hasData && (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Calculator className="h-4 w-4" aria-hidden="true" />
            {t('calculadora100.vacio')}
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          {t('calculadora100.notaFinal')}
        </p>
      </CardContent>
    </Card>
    </div>
  )
}
