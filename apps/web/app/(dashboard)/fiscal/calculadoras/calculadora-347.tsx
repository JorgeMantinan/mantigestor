'use client'

import { useMemo, useState, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Database, Loader2 } from 'lucide-react'
import { eur, parseEuros } from './types'
import { calcularModelo347 } from '@mantigestor/utils'
import type { OperacionTercero } from '@mantigestor/utils'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_MODELO_347 } from '@/lib/fiscal/guia-fiscal'
import { BotonPDF } from '@/components/boton-pdf'
import { generar347Automatico } from '@/lib/fiscal/auto-347'
import { createClient } from '@/lib/supabase/client'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { useLanguage } from '@/contexts/language-context'

export function CalculadoraModelo347() {
  const { t } = useLanguage()
  const [operaciones, setOperaciones] = useState<OperacionTercero[]>([])
  const [tercero, setTercero] = useState('')
  const [nif, setNif] = useState('')
  const [importeCompra, setImporteCompra] = useState('')
  const [importeVenta, setImporteVenta] = useState('')
  const [cantidadesPendientes, setCantidadesPendientes] = useState('')
  const [cargando, setCargando] = useState(false)
  const { perfilActivoId } = usePersonaActiva()

  const cargarDatosReales = useCallback(async () => {
    setCargando(true)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      let perfilId = perfilActivoId || user.id
      if (perfilActivoId) {
        const { data: perfil } = await supabase.from('perfiles').select('id').eq('id', perfilActivoId).single()
        if (perfil) perfilId = perfil.id
      } else {
        const { data: perfil } = await supabase.from('perfiles').select('id').eq('userId', user.id).single()
        if (perfil) perfilId = perfil.id
      }

      const resultado = await generar347Automatico(perfilId, new Date().getFullYear())
      if (!resultado) return
      setOperaciones(resultado.operaciones)
    } catch {
      // silently fail
    } finally {
      setCargando(false)
    }
  }, [perfilActivoId])

  const resultado = useMemo(() => calcularModelo347({ operaciones }), [operaciones])

  const addOperacion = () => {
    const compra = parseEuros(importeCompra) ?? 0
    const venta = parseEuros(importeVenta) ?? 0
    if (!tercero || !nif || (compra === 0 && venta === 0)) return

    setOperaciones(prev => [...prev, {
      tercero,
      nif,
      importeTotal: compra + venta,
      importeCompra: compra,
      importeVenta: venta,
      operacionInmueble: false,
      operacionSeguros: false,
      cantidadesPendientes: parseEuros(cantidadesPendientes) ?? 0,
    }])
    setTercero('')
    setNif('')
    setImporteCompra('')
    setImporteVenta('')
    setCantidadesPendientes('')
  }

  const removeOperacion = (idx: number) => {
    setOperaciones(prev => prev.filter((_, i) => i !== idx))
  }

  return (
    <div id="pdf-modelo-347" className="space-y-3">
      <BotonPDF elementId="pdf-modelo-347" filename="modelo-347" />
      <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{t('calculadora347.titulo')}</CardTitle>
            <CardDescription>
              {t('calculadora347.descripcion')}
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void cargarDatosReales()}
            disabled={cargando}
          >
            {cargando ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Database className="mr-1 h-3 w-3" aria-hidden="true" />
            )}
            {cargando ? t('common.loading') : t('calculadora347.cargarDatos')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <LabelConAyuda htmlFor="m347-tercero" ayuda={GUIA_MODELO_347.tercero}>{t('calculadora347.lblTercero')}</LabelConAyuda>
            <Input id="m347-tercero" value={tercero} onChange={e => setTercero(e.target.value)} placeholder={t('calculadora347.phNombre')} />
          </div>
          <div className="space-y-2">
            <Label>NIF</Label>
            <Input value={nif} onChange={e => setNif(e.target.value)} placeholder="B12345678" />
          </div>
          <div className="space-y-2">
            <Label>{t('calculadora347.lblCompras')}</Label>
            <Input type="number" step="0.01" value={importeCompra} onChange={e => setImporteCompra(e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-2">
            <Label>{t('calculadora347.lblVentas')}</Label>
            <Input type="number" step="0.01" value={importeVenta} onChange={e => setImporteVenta(e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-2">
            <LabelConAyuda htmlFor="m347-pendientes" ayuda={GUIA_MODELO_347.importeTotal}>{t('calculadora347.lblPendientes')}</LabelConAyuda>
            <Input id="m347-pendientes" type="number" step="0.01" value={cantidadesPendientes} onChange={e => setCantidadesPendientes(e.target.value)} placeholder="0.00" />
          </div>
        </div>

        <Button variant="outline" onClick={addOperacion} disabled={!tercero || !nif}>
          {t('calculadora347.anadirOperacion')}
        </Button>

        {operaciones.length > 0 && (
          <div className="space-y-3">
            <h4 className="font-medium text-sm">{t('calculadora347.listaOperaciones')} ({operaciones.length})</h4>
            <div className="space-y-2">
              {operaciones.map((op, i) => (
                <div key={i} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                  <div>
                    <span className="font-medium">{op.tercero}</span>
                    <span className="text-muted-foreground ml-2">{op.nif}</span>
                    <span className="text-muted-foreground ml-2">
                      — {t('calculadora347.filaCompra')}: {eur(op.importeCompra)} / {t('calculadora347.filaVenta')}: {eur(op.importeVenta)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{eur(op.importeTotal)}</span>
                    <Button variant="ghost" size="sm" onClick={() => removeOperacion(i)}>✕</Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora347.resTercerosDeclarados')}</dt>
            <dd className="text-lg font-semibold">{operaciones.length}</dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora347.resTercerosObligatorios')}</dt>
            <dd className="text-lg font-semibold">{resultado.numTerceros}</dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora347.resTotalCompras')}</dt>
            <dd className="text-lg font-semibold">{eur(resultado.totalCompras)}</dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t('calculadora347.resTotalVentas')}</dt>
            <dd className="text-lg font-semibold">{eur(resultado.totalVentas)}</dd>
          </div>
          <div className={`rounded-lg border p-3 sm:col-span-2 ${resultado.obligatorio ? 'border-red-500/50 bg-red-500/5' : 'border-green-500/50 bg-green-500/5'}`}>
            <dt className="text-xs text-muted-foreground">{t('calculadora347.resResultado')}</dt>
            <dd className={`font-bold ${resultado.obligatorio ? 'text-red-600' : 'text-green-600'}`}>
              {resultado.resumen}
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
    </div>
  )
}
