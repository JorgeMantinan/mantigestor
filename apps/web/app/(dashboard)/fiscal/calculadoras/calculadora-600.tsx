'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Scale } from 'lucide-react'
import { calcularModelo600, TIPO_GRAVAMEN_ITP_ORIENTATIVO } from '@mantigestor/utils'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_MODELO_600 } from '@/lib/fiscal/guia-fiscal'
import { BotonPDF } from '@/components/boton-pdf'
import { useLanguage } from '@/contexts/language-context'

const formatoEuros = (euros: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(euros)

export function CalculadoraModelo600() {
  const { t } = useLanguage()
  const [valorBien, setValorBien] = useState('')
  const [baseLiquidable, setBaseLiquidable] = useState('')
  const [tipoGravamen, setTipoGravamen] = useState(String(TIPO_GRAVAMEN_ITP_ORIENTATIVO))

  const resultado = useMemo(
    () =>
      calcularModelo600({
        valorBien: parseFloat(valorBien) || 0,
        baseLiquidable: baseLiquidable.trim() ? parseFloat(baseLiquidable) || 0 : undefined,
        tipoGravamenPct: tipoGravamen.trim() ? parseFloat(tipoGravamen) || 0 : undefined,
      }),
    [valorBien, baseLiquidable, tipoGravamen]
  )

  const hasData = parseFloat(valorBien) > 0

  return (
    <div id="pdf-modelo-600" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-600" filename="modelo-600" />
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <CardTitle>{t('calculadora600.titulo')}</CardTitle>
              <CardDescription>
                {t('calculadora600.descripcion')}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m600-valor" ayuda={GUIA_MODELO_600.valorBien}>{t('calculadora600.lblValor')}</LabelConAyuda>
              <Input id="m600-valor" type="number" min="0" step="0.01" placeholder="200000" value={valorBien} onChange={e => setValorBien(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m600-base" ayuda={GUIA_MODELO_600.baseLiquidable}>{t('calculadora600.lblBase')}</LabelConAyuda>
              <Input id="m600-base" type="number" min="0" step="0.01" placeholder="200000" value={baseLiquidable} onChange={e => setBaseLiquidable(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="m600-tipo" ayuda={GUIA_MODELO_600.tipoGravamen}>{t('calculadora600.lblTipo')}</LabelConAyuda>
              <Input id="m600-tipo" type="number" min="0" step="0.5" placeholder="6" value={tipoGravamen} onChange={e => setTipoGravamen(e.target.value)} />
            </div>
          </div>

          {hasData && (
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora600.resValor')}</dt>
                <dd className="text-lg font-semibold">{formatoEuros(resultado.valorBien)}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora600.resTipo')}</dt>
                <dd className="text-lg font-semibold">{resultado.tipoGravamen}%</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora600.resBase')}</dt>
                <dd className="text-lg font-semibold">{formatoEuros(resultado.baseLiquidable)}</dd>
              </div>
              <div className="rounded-lg border border-primary/50 bg-primary/5 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora600.resCuota')}</dt>
                <dd className="text-lg font-bold text-primary">{formatoEuros(resultado.cuota)}</dd>
              </div>
            </dl>
          )}

          {!hasData && (
            <p className="text-sm text-muted-foreground">
              {t('calculadora600.vacio')}
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            {t('calculadora600.notaFinal')}
          </p>
        </CardContent>
      </Card>
    </div>
  )
}