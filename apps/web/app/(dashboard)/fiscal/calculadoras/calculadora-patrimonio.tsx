'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { calcularCuotaEscala, type EscalaIrpf } from '@mantigestor/utils'
import { eur, parseEuros, type DatosFiscales } from './types'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_PATRIMONIO } from '@/lib/fiscal/guia-fiscal'
import { useLanguage } from '@/contexts/language-context'

export function CalculadoraPatrimonio({ datos }: { datos: DatosFiscales }) {
  const { t } = useLanguage()
  const [patrimonio, setPatrimonio] = useState('')

  const resultado = useMemo(() => {
    const cantidad = parseEuros(patrimonio)
    if (cantidad === null) return null

    const escalaActiva = datos.escalaPatrimonioAutonomica ?? datos.escalaPatrimonioEstatal
    if (!escalaActiva.length) return null

    const ambito = datos.escalaPatrimonioAutonomica ? 'AUTONOMICO' : 'ESTATAL'
    try {
      return calcularCuotaEscala(Math.round(cantidad * 100), {
        ambito,
        comunidad: datos.comunidadPatrimonio,
        taxYear: datos.taxYear,
        tramos: escalaActiva,
      } as EscalaIrpf)
    } catch {
      return null
    }
  }, [patrimonio, datos.escalaPatrimonioEstatal, datos.escalaPatrimonioAutonomica, datos.comunidadPatrimonio, datos.taxYear])

  const bonificacion = datos.bonificacionesPatrimonio[0] ?? null
  const cuotaConBonificacion = useMemo(() => {
    if (!resultado || !bonificacion || bonificacion.porcentajeCents === 0) return null
    const reduccion = Math.round(resultado.cuotaTotalCentimos * (bonificacion.porcentajeCents / 10000))
    const maxBonif = bonificacion.importeMaxCents ?? Infinity
    const bonifReal = Math.min(reduccion, maxBonif)
    return Math.max(0, resultado.cuotaTotalCentimos - bonifReal)
  }, [resultado, bonificacion])

  const tieneEscalaPropia = datos.escalaPatrimonioAutonomica !== null

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {tieneEscalaPropia
            ? t('calculadoraPatrimonio.tituloPropia')
                .replace('{comunidad}', datos.comunidadPatrimonio ?? '')
                .replace('{year}', String(datos.taxYear))
            : t('calculadoraPatrimonio.tituloEstatal').replace('{year}', String(datos.taxYear))}
        </CardTitle>
        <CardDescription>
          {tieneEscalaPropia
            ? t('calculadoraPatrimonio.descPropia').replace('{comunidad}', datos.comunidadPatrimonio ?? '')
            : t('calculadoraPatrimonio.descEstatal')}
          {' '}{bonificacion && bonificacion.porcentajeCents > 0
            ? t('calculadoraPatrimonio.descBonificacion').replace('{descripcion}', bonificacion.descripcion)
            : bonificacion && bonificacion.porcentajeCents === 0
              ? t('calculadoraPatrimonio.descComunidad')
                  .replace('{comunidad}', datos.comunidadPatrimonio ?? '')
                  .replace('{descripcion}', bonificacion.descripcion)
              : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-w-xs space-y-2">
          <LabelConAyuda htmlFor="patrimonio-neto" ayuda={GUIA_PATRIMONIO.patrimonioNeto!}>{t('calculadoraPatrimonio.lblPatrimonio')}</LabelConAyuda>
          <Input
            id="patrimonio-neto"
            type="number"
            min="0"
            step="0.01"
            placeholder="2000000"
            value={patrimonio}
            onChange={e => setPatrimonio(e.target.value)}
          />
        </div>

        {resultado && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">
                  {tieneEscalaPropia ? t('calculadoraPatrimonio.cuotaPropia') : t('calculadoraPatrimonio.cuotaEstatal')}
                </p>
                <p className="text-lg font-semibold">{eur(resultado.cuotaTotalCentimos)}</p>
                <p className="text-xs text-muted-foreground">
                  {t('calculadoraPatrimonio.tipoMedio').replace('{pct}', String(resultado.tipoMedioPct))}
                </p>
              </div>
              {cuotaConBonificacion !== null && (
                <div className="rounded-lg border border-primary/50 bg-primary/5 p-3">
                  <p className="text-xs text-muted-foreground">{t('calculadoraPatrimonio.cuotaTrasBonif')}</p>
                  <p className="text-lg font-bold text-primary">{eur(cuotaConBonificacion)}</p>
                  <p className="text-xs text-muted-foreground">{bonificacion!.descripcion}</p>
                </div>
              )}
              {bonificacion && bonificacion.porcentajeCents > 0 && cuotaConBonificacion !== null && (
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{t('calculadoraPatrimonio.ahorroBonif')}</p>
                  <p className="text-lg font-semibold text-green-600">{eur(resultado.cuotaTotalCentimos - cuotaConBonificacion)}</p>
                </div>
              )}
            </div>

            {bonificacion && bonificacion.condiciones && (
              <p className="text-xs text-muted-foreground">
                {t('calculadoraPatrimonio.condiciones').replace('{texto}', bonificacion.condiciones)}
              </p>
            )}

            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b">
                  <th className="py-1 font-normal">{t('calculadoraPatrimonio.cabTramo')}</th>
                  <th className="py-1 font-normal">{t('calculadoraPatrimonio.cabBaseGravada')}</th>
                  <th className="py-1 font-normal">{t('calculadoraPatrimonio.cabTipo')}</th>
                  <th className="py-1 font-normal text-right">{t('calculadoraPatrimonio.cabCuota')}</th>
                </tr>
              </thead>
              <tbody>
                {resultado.detalle.map(fila => (
                  <tr key={fila.tramo} className="border-b last:border-0">
                    <td className="py-1">{fila.tramo}</td>
                    <td className="py-1">{eur(fila.baseTramoCentimos)}</td>
                    <td className="py-1">{fila.tipoPct.toLocaleString('es-ES')}%</td>
                    <td className="py-1 text-right">{eur(fila.cuotaTramoCentimos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {datos.escalaPatrimonioEstatal.length > 0 && (
              <details className="rounded-md border">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{t('calculadoraPatrimonio.verEscala')}</summary>
                <table className="w-full text-sm px-3 pb-3">
                  <thead>
                    <tr className="text-left text-muted-foreground border-b">
                      <th className="py-1 font-normal">{t('calculadoraPatrimonio.cabDesde')}</th>
                      <th className="py-1 font-normal">{t('calculadoraPatrimonio.cabHasta')}</th>
                      <th className="py-1 font-normal text-right">{t('calculadoraPatrimonio.cabTipo')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.escalaPatrimonioEstatal.map(fila => (
                      <tr key={fila.tramo} className="border-b last:border-0">
                        <td className="py-1">{eur(fila.desdeEur * 100)}</td>
                        <td className="py-1">{fila.hastaEur === null ? t('calculadoraPatrimonio.enAdelante') : eur(fila.hastaEur * 100)}</td>
                        <td className="py-1 text-right">{fila.tipoPct.toLocaleString('es-ES')}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
