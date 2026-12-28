'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { eur, parseEuros } from './types'
import { calcularModelo193 } from '@mantigestor/utils'
import type { RetencionSeguro } from '@mantigestor/utils'
import { BotonPDF } from '@/components/boton-pdf'
import { useLanguage } from '@/contexts/language-context'

export function CalculadoraModelo193({ taxYear }: { taxYear: number }) {
  const { t } = useLanguage()
  const [retenciones, setRetenciones] = useState<RetencionSeguro[]>([])
  const [aseguradoNif, setAseguradoNif] = useState('')
  const [aseguradoNombre, setAseguradoNombre] = useState('')
  const [tipoRendimiento, setTipoRendimiento] = useState<RetencionSeguro['tipoRendimiento']>('intereses')
  const [baseRetencion, setBaseRetencion] = useState('')
  const [tipoRetencion, setTipoRetencion] = useState('19')

  const resultado = useMemo(() => calcularModelo193({ ejercicio: taxYear, retenciones }), [taxYear, retenciones])

  const addRetencion = () => {
    const base = parseEuros(baseRetencion) ?? 0
    const tipo = parseFloat(tipoRetencion) || 19
    if (!aseguradoNif || !aseguradoNombre || base === 0) return

    const retencionPracticada = Math.round(base * tipo / 100)

    setRetenciones(prev => [...prev, {
      aseguradoNif,
      aseguradoNombre,
      tipoRendimiento,
      baseRetencion: base,
      tipoRetencion: tipo,
      retencionPracticada,
    }])
    setAseguradoNif('')
    setAseguradoNombre('')
    setBaseRetencion('')
  }

  const removeRetencion = (idx: number) => {
    setRetenciones(prev => prev.filter((_, i) => i !== idx))
  }

  return (
    <div id="pdf-modelo-193" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-193" filename="modelo-193" />
      <Card>
      <CardHeader>
        <CardTitle>{t('calculadora193.titulo')}</CardTitle>
        <CardDescription>
          {t('calculadora193.descripcion')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>{t('calculadora193.lblNifAsegurado')}</Label>
            <Input value={aseguradoNif} onChange={e => setAseguradoNif(e.target.value)} placeholder="12345678A" />
          </div>
          <div className="space-y-2">
            <Label>{t('calculadora193.lblNombreAsegurado')}</Label>
            <Input value={aseguradoNombre} onChange={e => setAseguradoNombre(e.target.value)} placeholder={t('calculadora193.phAsegurado')} />
          </div>
          <div className="space-y-2">
            <Label>{t('calculadora193.lblTipoRendimiento')}</Label>
            <select
              value={tipoRendimiento}
              onChange={e => setTipoRendimiento(e.target.value as RetencionSeguro['tipoRendimiento'])}
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
            >
              <option value="intereses">{t('calculadora193.optIntereses')}</option>
              <option value="dividendos">{t('calculadora193.optDividendos')}</option>
              <option value="otro">{t('calculadora193.optOtro')}</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label>{t('calculadora193.lblBaseRetencion')}</Label>
            <Input type="number" step="0.01" value={baseRetencion} onChange={e => setBaseRetencion(e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-2">
            <Label>{t('calculadora193.lblTipoRetencion')}</Label>
            <Input type="number" step="0.01" value={tipoRetencion} onChange={e => setTipoRetencion(e.target.value)} placeholder="19" />
          </div>
        </div>

        <Button variant="outline" onClick={addRetencion} disabled={!aseguradoNif || !aseguradoNombre}>
          {t('calculadora193.anadirRetencion')}
        </Button>

        {retenciones.length > 0 && (
          <div className="space-y-3">
            <h4 className="font-medium text-sm">{t('calculadora193.titRetenciones').replace('{n}', String(retenciones.length))}</h4>
            <div className="space-y-2">
              {retenciones.map((r, i) => (
                <div key={i} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                  <div>
                    <span className="font-medium">{r.aseguradoNombre}</span>
                    <span className="text-muted-foreground ml-2">{r.aseguradoNif}</span>
                    <span className="text-muted-foreground ml-2">
                      {t('calculadora193.filaBase')} {eur(r.baseRetencion)} @ {r.tipoRetencion}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{eur(r.retencionPracticada)}</span>
                    <Button variant="ghost" size="sm" onClick={() => removeRetencion(i)}>✕</Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora193.resAsegurados')}</dt>
            <dd className="text-lg font-semibold">{resultado.numAsegurados}</dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora193.resBaseTotal')}</dt>
            <dd className="text-lg font-semibold">{eur(resultado.totalBaseRetencion)}</dd>
          </div>
          <div className="rounded-lg border p-3 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t('calculadora193.resTotalRetenciones')}</dt>
            <dd className="text-lg font-semibold">{eur(resultado.totalRetenciones)}</dd>
          </div>
          <div className="rounded-lg border p-3 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t('calculadora193.resResumen')}</dt>
            <dd className="font-bold">{resultado.resumen}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
    </div>
  )
}
