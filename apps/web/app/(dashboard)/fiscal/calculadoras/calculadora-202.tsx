'use client'

import { useState, useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { LabelConAyuda } from './label-con-ayuda'
import { calcularModelo202, ETIQUETA_ENTIDAD_202, type Modalidad202, type Entidad202 } from '@mantigestor/utils'
import { eur } from './types'
import { BotonPDF } from '@/components/boton-pdf'
import { useLanguage } from '@/contexts/language-context'

interface Props {
  taxYear: number
}

export function Calculadora202({ taxYear }: Props) {
  const [modalidad, setModalidad] = useState<Modalidad202>('cuota')
  const [entidad, setEntidad] = useState<Entidad202>('general')
  const [cifraNegocios10M, setCifraNegocios10M] = useState(false)
  const [cuotaIntegra, setCuotaIntegra] = useState('')
  const [baseImponible, setBaseImponible] = useState('')
  const [pagosAnteriores, setPagosAnteriores] = useState('')
  const { t } = useLanguage()

  const resultado = useMemo(() => {
    try {
      return calcularModelo202({
        modalidad,
        entidad,
        cifraNegocios10M,
        cuotaIntegraUltimoPeriodoCents: Math.round((parseFloat(cuotaIntegra) || 0) * 100),
        baseImponiblePeriodoCents: Math.round((parseFloat(baseImponible) || 0) * 100),
        pagosAnterioresCents: Math.round((parseFloat(pagosAnteriores) || 0) * 100),
      })
    } catch {
      return null
    }
  }, [modalidad, entidad, cifraNegocios10M, cuotaIntegra, baseImponible, pagosAnteriores])

  return (
    <div id="pdf-modelo-202" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-202" filename="modelo-202" />
      <Card>
      <CardHeader>
        <CardTitle>{t('calculadora202.titulo').replace('{year}', String(taxYear))}</CardTitle>
        <CardDescription>
          {t('calculadora202.descripcion')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <LabelConAyuda
              htmlFor="s202-modalidad"
              ayuda={{
                titulo: t('calculadora202.modalidadAyudaTitulo'),
                contenido: t('calculadora202.modalidadAyudaContenido'),
              }}
            >
              {t('calculadora202.modalidad')}
            </LabelConAyuda>
            <select
              id="s202-modalidad"
              value={modalidad}
              onChange={e => setModalidad(e.target.value as Modalidad202)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="cuota">{t('calculadora202.opcionCuota')}</option>
              <option value="base">{t('calculadora202.opcionBase')}</option>
            </select>
          </div>

          <div className="space-y-2">
            <LabelConAyuda
              htmlFor="s202-entidad"
              ayuda={{
                titulo: t('calculadora202.entidadAyudaTitulo'),
                contenido: t('calculadora202.entidadAyudaContenido'),
              }}
            >
              {t('calculadora202.entidad')}
            </LabelConAyuda>
            <select
              id="s202-entidad"
              value={entidad}
              onChange={e => setEntidad(e.target.value as Entidad202)}
              disabled={modalidad === 'cuota'}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:opacity-50"
            >
              {(Object.keys(ETIQUETA_ENTIDAD_202) as Entidad202[]).map(k => (
                <option key={k} value={k}>
                  {ETIQUETA_ENTIDAD_202[k]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {modalidad === 'base' && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={cifraNegocios10M}
              onChange={e => setCifraNegocios10M(e.target.checked)}
            />
            {t('calculadora202.cifraNegocios10M')}
          </label>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {modalidad === 'cuota' ? (
            <div className="space-y-2">
              <LabelConAyuda
                htmlFor="s202-cuota"
                ayuda={{
                  titulo: t('calculadora202.cuotaAyudaTitulo'),
                  contenido: t('calculadora202.cuotaAyudaContenido'),
                }}
              >
                {t('calculadora202.cuotaLabel')}
              </LabelConAyuda>
              <Input
                id="s202-cuota"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={cuotaIntegra}
                onChange={e => setCuotaIntegra(e.target.value)}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <LabelConAyuda
                htmlFor="s202-base"
                ayuda={{
                  titulo: t('calculadora202.baseAyudaTitulo'),
                  contenido: t('calculadora202.baseAyudaContenido'),
                }}
              >
                {t('calculadora202.baseLabel')}
              </LabelConAyuda>
              <Input
                id="s202-base"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={baseImponible}
                onChange={e => setBaseImponible(e.target.value)}
              />
            </div>
          )}
          <div className="space-y-2">
            <LabelConAyuda
              htmlFor="s202-pagos"
              ayuda={{
                titulo: t('calculadora202.pagosAyudaTitulo'),
                contenido: t('calculadora202.pagosAyudaContenido'),
              }}
            >
              {t('calculadora202.pagosLabel')}
            </LabelConAyuda>
            <Input
              id="s202-pagos"
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00"
              value={pagosAnteriores}
              onChange={e => setPagosAnteriores(e.target.value)}
            />
          </div>
        </div>

        {resultado && (
          <div className="rounded-lg border p-4 space-y-3">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded bg-muted/50 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora202.tipoAplicable')}</dt>
                <dd className="text-sm font-medium">{resultado.tipoAplicable}</dd>
              </div>
              <div className="rounded bg-muted/50 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora202.baseCalculo')}</dt>
                <dd className="text-lg font-bold">{eur(resultado.baseCalculoCents)}</dd>
              </div>
              <div className="rounded bg-muted/50 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora202.importePlazo')}</dt>
                <dd className="text-lg font-bold">{eur(resultado.pagoTrimestralCents)}</dd>
              </div>
              <div className="rounded bg-muted/50 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora202.pagosAnteriores')}</dt>
                <dd className="text-lg font-semibold">{eur(resultado.pagosAnterioresCents)}</dd>
              </div>
              <div className="rounded border border-primary/50 bg-primary/5 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora202.totalPlazo')}</dt>
                <dd className="text-xl font-bold text-primary">{eur(resultado.totalAPagarCents)}</dd>
              </div>
              <div className="rounded bg-muted/50 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora202.totalAnual')}</dt>
                <dd className="text-lg font-semibold">{eur(resultado.totalAnualEstimadoCents)}</dd>
              </div>
            </dl>
          </div>
        )}
      </CardContent>
    </Card>
    </div>
  )
}
