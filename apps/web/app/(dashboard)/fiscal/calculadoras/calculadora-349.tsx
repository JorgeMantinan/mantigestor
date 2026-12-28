'use client'

import { useMemo, useState, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { eur, parseEuros } from './types'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_MODELO_349 } from '@/lib/fiscal/guia-fiscal'
import { calcularModelo349 } from '@mantigestor/utils'
import type { OperacionIntracomunitaria } from '@mantigestor/utils'
import { BotonPDF } from '@/components/boton-pdf'
import { generar349Automatico } from '@/lib/fiscal/auto-349'
import { createClient } from '@/lib/supabase/client'
import { Database } from 'lucide-react'
import { useLanguage } from '@/contexts/language-context'

// Dataset de nombres de países (mismo criterio que PAISES_OSS: sin traducir)
const PAISES_UE = [
  'Alemania', 'Austria', 'Bélgica', 'Bulgaria', 'Croacia',
  'Dinamarca', 'Eslovaquia', 'Eslovenia', 'Estonia', 'Finlandia',
  'Francia', 'Grecia', 'Hungría', 'Irlanda', 'Italia',
  'Letonia', 'Lituania', 'Luxemburgo', 'Malta', 'Países Bajos',
  'Polonia', 'Portugal', 'República Checa', 'Rumanía', 'Suecia',
]

export function CalculadoraModelo349({ datosIniciales }: { datosIniciales?: { operaciones?: Array<{ tercero: string; nif: string; pais: string; tipo: string; baseImponible: number }> } } = {}) {
  const { t } = useLanguage()
  const [operaciones, setOperaciones] = useState<OperacionIntracomunitaria[]>(() => {
    if (!datosIniciales?.operaciones) return []
    return datosIniciales.operaciones.map(op => ({
      tercero: op.tercero,
      nif: op.nif,
      pais: op.pais,
      tipo: op.tipo as OperacionIntracomunitaria['tipo'],
      baseImponible: op.baseImponible,
    }))
  })
  const [tercero, setTercero] = useState('')
  const [nif, setNif] = useState('')
  const [pais, setPais] = useState('')
  const [tipo, setTipo] = useState<OperacionIntracomunitaria['tipo']>('entrega')
  const [baseImponible, setBaseImponible] = useState('')
  const [periodo, setPeriodo] = useState<'trimestral' | 'mensual'>('trimestral')
  const [cargando, setCargando] = useState(false)

  const cargarDatosReales = useCallback(async () => {
    setCargando(true)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data: perfil } = await supabase
        .from('perfiles')
        .select('id')
        .eq('userId', user.id)
        .single()
      if (!perfil) return
      const resultado = await generar349Automatico(perfil.id, new Date().getFullYear())
      if (!resultado) return
      setOperaciones(resultado.operaciones)
    } catch {
      // silently fail
    } finally {
      setCargando(false)
    }
  }, [])

  const resultado = useMemo(() => calcularModelo349({ operaciones, periodo }), [operaciones, periodo])

  const addOperacion = () => {
    const base = parseEuros(baseImponible)
    if (!tercero || !nif || !pais || base === null) return

    setOperaciones(prev => [...prev, {
      tercero,
      nif,
      pais,
      tipo,
      baseImponible: base,
    }])
    setTercero('')
    setNif('')
    setBaseImponible('')
  }

  const removeOperacion = (idx: number) => {
    setOperaciones(prev => prev.filter((_, i) => i !== idx))
  }

  const labels: Record<OperacionIntracomunitaria['tipo'], string> = {
    entrega: t('calculadora349.optEntrega'),
    adquisicion: t('calculadora349.optAdquisicion'),
    servicios: t('calculadora349.optServicios'),
  }

  return (
    <div id="pdf-modelo-349" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-349" filename="modelo-349" />
      <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{t('calculadora349.titulo')}</CardTitle>
            <CardDescription>
              {t('calculadora349.descripcion')}
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void cargarDatosReales()}
            disabled={cargando}
          >
            <Database className="mr-1 h-3 w-3" aria-hidden="true" />
            {cargando ? t('common.loading') : t('calculadora349.cargarDatos')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-w-xs space-y-2">
          <Label>{t('calculadora349.lblPeriodo')}</Label>
          <select value={periodo} onChange={e => setPeriodo(e.target.value as 'trimestral' | 'mensual')}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
            <option value="trimestral">{t('calculadora349.optTrimestral')}</option>
            <option value="mensual">{t('calculadora349.optMensual')}</option>
          </select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <LabelConAyuda htmlFor="tercero" ayuda={GUIA_MODELO_349.tercero}>{t('calculadora349.lblTercero')}</LabelConAyuda>
            <Input id="tercero" value={tercero} onChange={e => setTercero(e.target.value)} placeholder={t('calculadora349.phNombre')} />
          </div>
          <div className="space-y-2">
            <Label>NIF</Label>
            <Input value={nif} onChange={e => setNif(e.target.value)} placeholder="DE123456789" />
          </div>
          <div className="space-y-2">
            <LabelConAyuda htmlFor="pais" ayuda={GUIA_MODELO_349.pais}>{t('calculadora349.lblPais')}</LabelConAyuda>
            <select id="pais" value={pais} onChange={e => setPais(e.target.value)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              <option value="">{t('calculadora349.phSeleccionar')}</option>
              {PAISES_UE.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <Label>{t('calculadora349.lblTipo')}</Label>
            <select value={tipo} onChange={e => setTipo(e.target.value as OperacionIntracomunitaria['tipo'])}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              <option value="entrega">{labels.entrega}</option>
              <option value="adquisicion">{labels.adquisicion}</option>
              <option value="servicios">{labels.servicios}</option>
            </select>
          </div>
          <div className="space-y-2">
            <LabelConAyuda htmlFor="baseImponible" ayuda={GUIA_MODELO_349.baseImponible}>{t('calculadora349.lblBaseImponible')}</LabelConAyuda>
            <Input id="baseImponible" type="number" step="0.01" value={baseImponible} onChange={e => setBaseImponible(e.target.value)} placeholder="0.00" />
          </div>
        </div>

        <Button variant="outline" onClick={addOperacion} disabled={!tercero || !nif || !pais}>
          {t('calculadora349.anadirOperacion')}
        </Button>

        {operaciones.length > 0 && (
          <div className="space-y-3">
            <h4 className="font-medium text-sm">{t('calculadora349.listaOperaciones')} ({operaciones.length})</h4>
            <div className="space-y-2">
              {operaciones.map((op, i) => (
                <div key={i} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                  <div>
                    <span className="font-medium">{op.tercero}</span>
                    <span className="text-muted-foreground ml-2">{op.nif} · {op.pais}</span>
                    <span className="text-muted-foreground ml-2">— {labels[op.tipo]}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{eur(op.baseImponible)}</span>
                    <Button variant="ghost" size="sm" onClick={() => removeOperacion(i)}>✕</Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora349.resTotalEntregas')}</dt>
            <dd className="text-lg font-semibold">{eur(resultado.totalEntregas)}</dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora349.resTotalAdquisiciones')}</dt>
            <dd className="text-lg font-semibold">{eur(resultado.totalAdquisiciones)}</dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora349.resTotalServicios')}</dt>
            <dd className="text-lg font-semibold">{eur(resultado.totalServicios)}</dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora349.resNumOperaciones')}</dt>
            <dd className="text-lg font-semibold">{resultado.numOperaciones}</dd>
          </div>
          <div className={`rounded-lg border p-3 sm:col-span-2 ${resultado.debePresentar ? 'border-blue-500/50 bg-blue-500/5' : 'border-green-500/50 bg-green-500/5'}`}>
            <dt className="text-xs text-muted-foreground">{t('calculadora349.resResultado')}</dt>
            <dd className={`font-bold ${resultado.debePresentar ? 'text-blue-600' : 'text-green-600'}`}>
              {resultado.resumen}
            </dd>
          </div>
        </dl>

        {Object.keys(resultado.porPais).length > 0 && (
          <div>
            <h4 className="font-medium text-sm mb-2">{t('calculadora349.resDesglosePais')}</h4>
            <div className="space-y-1">
              {Object.entries(resultado.porPais).map(([p, datos]) => (
                <div key={p} className="flex justify-between text-sm">
                  <span>{p}</span>
                  <span className="font-medium">
                    {t('calculadora349.etqEntregas')}: {eur(datos.entregas)} · {t('calculadora349.etqAdquisiciones')}: {eur(datos.adquisiciones)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
    </div>
  )
}
