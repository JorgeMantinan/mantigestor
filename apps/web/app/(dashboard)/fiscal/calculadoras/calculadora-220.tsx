'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { eur, parseEuros } from './types'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_MODELO_220 } from '@/lib/fiscal/guia-fiscal'
import { calcularModelo220 } from '@mantigestor/utils'
import type { EntidadGrupo } from '@mantigestor/utils'
import { BotonPDF } from '@/components/boton-pdf'
import { useLanguage } from '@/contexts/language-context'

export function CalculadoraModelo220() {
  const { t } = useLanguage()
  const [entidades, setEntidades] = useState<EntidadGrupo[]>([])
  const [nombre, setNombre] = useState('')
  const [nif, setNif] = useState('')
  const [base, setBase] = useState('')
  const [cuota, setCuota] = useState('')
  const [pagosAnt, setPagosAnt] = useState('')

  const resultado = useMemo(() => {
    return calcularModelo220({
      entidades,
      cuotaConsolidada: entidades.reduce((s, e) => s + e.cuotaIntegra, 0),
      pagosAnteriores: Math.round((parseEuros(pagosAnt) ?? 0) * 100),
    })
  }, [entidades, pagosAnt])

  const addEntidad = () => {
    const b = parseEuros(base)
    const c = parseEuros(cuota)
    if (!nombre || b === null || c === null) return
    setEntidades(prev => [...prev, {
      nombre,
      nif,
      baseImponible: Math.round(b * 100),
      cuotaIntegra: Math.round(c * 100),
    }])
    setNombre('')
    setNif('')
    setBase('')
    setCuota('')
  }

  const removeEntidad = (idx: number) =>
    setEntidades(prev => prev.filter((_, i) => i !== idx))

  return (
    <div id="pdf-modelo-220" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-220" filename="modelo-220" />
      <Card>
      <CardHeader>
        <CardTitle>{t('calculadora220.titulo')}</CardTitle>
        <CardDescription>{t('calculadora220.descripcion')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>{t('calculadora220.lblNombre')}</Label>
            <Input value={nombre} onChange={e => setNombre(e.target.value)} placeholder={t('calculadora220.phRazonSocial')} />
          </div>
          <div className="space-y-2">
            <Label>NIF</Label>
            <Input value={nif} onChange={e => setNif(e.target.value)} placeholder="B12345678" />
          </div>
          <div className="space-y-2">
            <LabelConAyuda htmlFor="baseImponible" ayuda={GUIA_MODELO_220.baseImponible}>{t('calculadora220.lblBaseImponible')}</LabelConAyuda>
            <Input id="baseImponible" type="number" step="0.01" value={base} onChange={e => setBase(e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-2">
            <LabelConAyuda htmlFor="cuotaIntegra" ayuda={GUIA_MODELO_220.cuotaIntegra}>{t('calculadora220.lblCuotaIntegra')}</LabelConAyuda>
            <Input id="cuotaIntegra" type="number" step="0.01" value={cuota} onChange={e => setCuota(e.target.value)} placeholder="0.00" />
          </div>
        </div>

        <Button variant="outline" onClick={addEntidad} disabled={!nombre || !base || !cuota}>
          {t('calculadora220.anadirEntidad')}
        </Button>

        {entidades.length > 0 && (
          <div className="space-y-2">
            <h4 className="font-medium text-sm">{t('calculadora220.entidadesGrupo')}</h4>
            {entidades.map((ent, i) => (
              <div key={i} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                <div>
                  <span className="font-medium">{ent.nombre}</span>
                  {ent.nif && <span className="text-muted-foreground ml-2">({ent.nif})</span>}
                </div>
                <div className="flex items-center gap-3">
                  <span>{t('calculadora220.etqBase')}: {eur(ent.baseImponible)}</span>
                  <span className="font-medium">{t('calculadora220.etqCuota')}: {eur(ent.cuotaIntegra)}</span>
                  <Button variant="ghost" size="sm" onClick={() => removeEntidad(i)}>✕</Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="max-w-xs space-y-2">
          <Label>{t('calculadora220.lblPagosAnteriores')}</Label>
          <Input type="number" step="0.01" value={pagosAnt} onChange={e => setPagosAnt(e.target.value)} placeholder="0.00" />
        </div>

        {entidades.length > 0 && (
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadora220.resBaseTotal')}</dt>
              <dd className="text-lg font-semibold">{eur(resultado.totalBaseImponible)}</dd>
            </div>
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadora220.resCuotaConsolidada')}</dt>
              <dd className="text-lg font-semibold">{eur(resultado.cuotaConsolidada)}</dd>
            </div>
            {resultado.aPagar > 0 && (
              <div className="rounded-lg border border-red-500/50 bg-red-500/5 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora220.resTotalAPagar')}</dt>
                <dd className="text-lg font-bold text-red-600">{eur(resultado.aPagar)}</dd>
              </div>
            )}
            {resultado.aDevolver > 0 && (
              <div className="rounded-lg border border-green-500/50 bg-green-500/5 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadora220.resTotalADevolver')}</dt>
                <dd className="text-lg font-bold text-green-600">{eur(resultado.aDevolver)}</dd>
              </div>
            )}
          </dl>
        )}
      </CardContent>
    </Card>
    </div>
  )
}
