'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { seleccionarTramoReta, estimarCuotaReta } from '@mantigestor/utils'
import { eur, parseEuros, type DatosFiscales } from './types'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_RETA } from '@/lib/fiscal/guia-fiscal'
import { useLanguage } from '@/contexts/language-context'

export function CalculadoraReta({ datos }: { datos: DatosFiscales }) {
  const { t } = useLanguage()
  const [rendimiento, setRendimiento] = useState('')

  const estimacion = useMemo(() => {
    const cantidad = parseEuros(rendimiento)
    if (cantidad === null || !datos.tramosReta.length) return null
    try {
      const tramo = seleccionarTramoReta(Math.round(cantidad * 100), datos.tramosReta)
      const pct = datos.cotizacionRetaPct ?? 31.5
      return estimarCuotaReta(tramo, pct)
    } catch {
      return null
    }
  }, [rendimiento, datos.tramosReta, datos.cotizacionRetaPct])

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {t('calculadoraReta.titulo').replace('{tabla}', datos.tramosReta[0]?.tabla ?? '')}
        </CardTitle>
        <CardDescription>
          {t('calculadoraReta.descripcion')}
          {datos.cotizacionRetaPct != null
            ? t('calculadoraReta.descripcionPct').replace('{pct}', String(datos.cotizacionRetaPct))
            : ''}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-w-xs space-y-2">
          <LabelConAyuda htmlFor="rendimiento-retas" ayuda={GUIA_RETA.rendimientoReta!}>{t('calculadoraReta.lblRendimiento')}</LabelConAyuda>
          <Input
            id="rendimiento-retas"
            type="number"
            min="0"
            step="0.01"
            placeholder="1500"
            value={rendimiento}
            onChange={e => setRendimiento(e.target.value)}
          />
        </div>

        {estimacion && (
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadoraReta.resBaseMinima')}</dt>
              <dd className="text-lg font-semibold">{eur(estimacion.baseMinimaCentimos)}</dd>
            </div>
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadoraReta.resBaseMaxima')}</dt>
              <dd className="text-lg font-semibold">
                {estimacion.baseMaximaCentimos === null ? '—' : eur(estimacion.baseMaximaCentimos)}
              </dd>
            </div>
            <div className="rounded-lg border border-primary/50 bg-primary/5 p-3">
              <dt className="text-xs text-muted-foreground">
                {t('calculadoraReta.resCuota').replace('{pct}', String(datos.cotizacionRetaPct ?? 31.5))}
              </dt>
              <dd className="text-lg font-bold text-primary">
                {estimacion.cuotaEstimadaMinCentimos === null
                  ? '—'
                  : `${eur(estimacion.cuotaEstimadaMinCentimos)}${estimacion.cuotaEstimadaMaxCentimos !== null ? ` – ${eur(estimacion.cuotaEstimadaMaxCentimos)}` : ''}`}
              </dd>
            </div>
          </dl>
        )}

        <details className="rounded-md border">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{t('calculadoraReta.verTabla')}</summary>
          <table className="w-full text-sm px-3 pb-3">
            <thead>
              <tr className="text-left text-muted-foreground border-b">
                <th className="py-1 font-normal">{t('calculadoraReta.cabRendimiento')}</th>
                <th className="py-1 font-normal">{t('calculadoraReta.cabBaseMin')}</th>
                <th className="py-1 font-normal">{t('calculadoraReta.cabBaseMax')}</th>
                <th className="py-1 font-normal text-right">{t('calculadoraReta.cabCuotaRef')}</th>
              </tr>
            </thead>
            <tbody>
              {[...datos.tramosReta].sort((a, b) => a.tramo - b.tramo).map(fila => (
                <tr key={fila.tramo} className="border-b last:border-0">
                  <td className="py-1">
                    {fila.rendimientoNetoDesdeEur.toLocaleString('es-ES')} €
                    {fila.rendimientoNetoHastaEur === null
                      ? ` ${t('calculadoraReta.filaOMas')}`
                      : ` – ${fila.rendimientoNetoHastaEur.toLocaleString('es-ES')} €`}
                  </td>
                  <td className="py-1">{eur(Math.round(fila.baseMinimaEur * 100))}</td>
                  <td className="py-1">{fila.baseMaximaEur === null ? '—' : eur(Math.round(fila.baseMaximaEur * 100))}</td>
                  <td className="py-1 text-right">{fila.cuotaMinimaRefEur === null ? '—' : eur(Math.round(fila.cuotaMinimaRefEur * 100))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </CardContent>
    </Card>
  )
}
