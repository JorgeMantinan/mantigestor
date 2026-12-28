'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Plus, Trash2, Landmark } from 'lucide-react'
import { calcularModelo123 } from '@mantigestor/utils'
import { LabelConAyuda } from './label-con-ayuda'
import { BotonPDF } from '@/components/boton-pdf'
import { eur } from './types'
import { useLanguage } from '@/contexts/language-context'

const eurosACentimos = (v: string): number => Math.round((parseFloat(v) || 0) * 100)

interface FilaConcepto {
  tipo: 'intereses' | 'dividendos' | 'otros'
  baseImponible: string
  retencionPct: string
}

const FILA_VACIA: FilaConcepto = { tipo: 'intereses', baseImponible: '', retencionPct: '19' }

export function CalculadoraModelo123() {
  const { t } = useLanguage()
  const [conceptos, setConceptos] = useState<FilaConcepto[]>([{ ...FILA_VACIA }])
  const [trimestre, setTrimestre] = useState<1 | 2 | 3 | 4>(1)

  const TIPO_LABELS: Record<string, string> = {
    intereses: t('calculadora123.intereses'),
    dividendos: t('calculadora123.dividendos'),
    otros: t('calculadora123.otrosRendimientos'),
  }

  const actualizar = (idx: number, campo: keyof FilaConcepto, valor: string) => {
    setConceptos(prev => prev.map((c, i) => {
      if (i !== idx) return c
      const actualizado = { ...c, [campo]: valor }
      // Auto-actualizar retención según tipo y base
      if (campo === 'tipo' || campo === 'baseImponible') {
        // Retención sobre capital mobiliario: 19 % fijo (art. 101.4 LIRPF)
        actualizado.retencionPct = '19'
      }
      return actualizado
    }))
  }

  const agregarFila = () => setConceptos(prev => [...prev, { ...FILA_VACIA }])
  const eliminarFila = (idx: number) => setConceptos(prev => prev.filter((_, i) => i !== idx))

  const datosConceptos = useMemo(() =>
    conceptos
      .filter(c => parseFloat(c.baseImponible) > 0)
      .map(c => ({
        tipo: c.tipo,
        baseImponible: eurosACentimos(c.baseImponible),
        retencionPct: parseFloat(c.retencionPct) || 19,
      })),
    [conceptos]
  )

  const resultado = useMemo(() =>
    calcularModelo123({ conceptos: datosConceptos, trimestre }),
    [datosConceptos, trimestre]
  )

  const hasData = resultado.totalBase > 0

  return (
    <div id="pdf-modelo-123" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-123" filename="modelo-123" />
      <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Landmark className="h-5 w-5 text-primary" aria-hidden="true" />
          <div>
            <CardTitle>{t('calculadora123.titulo')}</CardTitle>
            <CardDescription>
              {t('calculadora123.descripcion')}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Trimestre */}
        <div className="flex gap-2">
          {([1, 2, 3, 4] as const).map(n => (
            <Button
              key={n}
              type="button"
              size="sm"
              variant={trimestre === n ? 'secondary' : 'outline'}
              onClick={() => setTrimestre(n)}
            >
              {t('calculadora123.trimestre').replace('{n}', String(n))}
            </Button>
          ))}
        </div>

        {/* Tabla de conceptos */}
        <div className="space-y-2">
          {conceptos.map((c, idx) => (
            <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_2fr_1fr_1fr_auto] items-end rounded-lg border p-3">
              <div className="space-y-1">
                <Label>{t('calculadora123.campoTipo')}</Label>
                <select
                  value={c.tipo}
                  onChange={e => actualizar(idx, 'tipo', e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                >
                  <option value="intereses">{t('calculadora123.intereses')}</option>
                  <option value="dividendos">{t('calculadora123.dividendos')}</option>
                  <option value="otros">{t('calculadora123.otros')}</option>
                </select>
              </div>
              <div className="space-y-1">
                <LabelConAyuda htmlFor={`base123-${idx}`}>{t('calculadora123.baseImponible')}</LabelConAyuda>
                <Input id={`base123-${idx}`} type="number" min="0" step="0.01" value={c.baseImponible} onChange={e => actualizar(idx, 'baseImponible', e.target.value)} placeholder="5000.00" />
              </div>
              <div className="space-y-1">
                <Label>{t('calculadora123.retencion')}</Label>
                <Input type="number" min="0" max="50" step="1" value={c.retencionPct} onChange={e => actualizar(idx, 'retencionPct', e.target.value)} />
              </div>
              <div className="space-y-1 hidden sm:block">
                <Label className="invisible">{t('calculadora123.retencionEstimada')}</Label>
                <p className="h-9 flex items-center text-sm text-muted-foreground">
                  {parseFloat(c.baseImponible) > 0 && (
                    <>{eur(eurosACentimos(c.baseImponible) * (parseFloat(c.retencionPct) / 100))}</>
                  )}
                </p>
              </div>
              {conceptos.length > 1 && (
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-destructive" onClick={() => eliminarFila(idx)}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={agregarFila}>
            <Plus className="mr-1 h-3 w-3" aria-hidden="true" />
            {t('calculadora123.anadirConcepto')}
          </Button>
        </div>

        {/* Escala referencial */}
        <div className="rounded-lg border p-3 text-xs text-muted-foreground">
          <p className="font-medium mb-1">{t('calculadora123.escalaTitulo')}</p>
          <p>{t('calculadora123.escalaValores')}</p>
        </div>

        {/* Resultado */}
        {hasData && (
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadora123.totalBase')}</dt>
              <dd className="text-lg font-semibold">{eur(resultado.totalBase)}</dd>
            </div>
            <div className="rounded-lg border border-primary/50 bg-primary/5 p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadora123.totalRetenciones')}</dt>
              <dd className="text-lg font-bold text-primary">{eur(resultado.totalRetenciones)}</dd>
            </div>
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('documentosTipo.trimestre')}</dt>
              <dd className="text-lg font-semibold">{resultado.trimestre}º</dd>
            </div>
          </dl>
        )}

        {/* Desglose */}
        {resultado.desglose.length > 0 && (
          <div className="rounded-lg border overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-2 text-left font-medium">{t('calculadora123.campoTipo')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('calculadora123.cabBase')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('calculadora123.cabRetPct')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('calculadora123.cabRetencion')}</th>
                </tr>
              </thead>
              <tbody>
                {resultado.desglose.map((d, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="px-3 py-2">{TIPO_LABELS[d.tipo] ?? d.tipo}</td>
                    <td className="px-3 py-2 text-right">{eur(d.baseImponible)}</td>
                    <td className="px-3 py-2 text-right">{d.retencionPct}%</td>
                    <td className="px-3 py-2 text-right font-medium">{eur(d.retencion)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!hasData && (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Landmark className="h-4 w-4" aria-hidden="true" />
            {t('calculadora123.vacio')}
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          {t('calculadora123.notaFinal')}
        </p>
      </CardContent>
    </Card>
    </div>
  )
}
