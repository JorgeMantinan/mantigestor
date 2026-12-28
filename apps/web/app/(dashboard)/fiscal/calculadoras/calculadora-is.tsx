'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { eur, parseEuros, type DatosFiscales } from './types'
import type { TipoIs } from '@/lib/fiscal/datos'
import { LabelConAyuda } from './label-con-ayuda'
import { GUIA_IS } from '@/lib/fiscal/guia-fiscal'
import { useLanguage } from '@/contexts/language-context'

export function CalculadoraIs({ datos }: { datos: DatosFiscales }) {
  const { t } = useLanguage()
  const anios = useMemo(
    () => [...new Set(datos.tiposIs.map(op => op.taxYear))].sort((a, b) => b - a),
    [datos.tiposIs]
  )
  const [anioSel, setAnioSel] = useState<number>(anios[0] ?? 2026)
  const [entidadSel, setEntidadSel] = useState<string>('')
  const [base, setBase] = useState('')

  const tiposAnio = datos.tiposIs.filter(op => op.taxYear === anioSel)
  const tipo: TipoIs | undefined = tiposAnio.find(op => op.tipoEntidad === entidadSel) ?? tiposAnio[0]

  const cuota = useMemo(() => {
    const cantidad = parseEuros(base)
    if (cantidad === null || !tipo) return null
    return Math.round(cantidad * 100 * (tipo.tipoPct / 100))
  }, [base, tipo])

  const baseImponible = parseEuros(base)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('calculadoraIS.titulo')}</CardTitle>
        <CardDescription>{t('calculadoraIS.descripcion')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {anios.map(a => (
            <button
              key={a}
              type="button"
              onClick={() => { setAnioSel(a); setEntidadSel('') }}
              className={`rounded-md px-3 py-1.5 text-sm border transition-colors ${
                a === anioSel ? 'bg-secondary text-secondary-foreground' : 'hover:bg-muted'
              }`}
            >
              {a}{datos.tiposIs.some(op => op.taxYear === a && op.previsto) ? ` ${t('calculadoraIS.previsto')}` : ''}
            </button>
          ))}
        </div>

        <div className="space-y-2 max-w-md">
          <LabelConAyuda htmlFor="entidad-is" ayuda={GUIA_IS.tipoEntidad!}>{t('calculadoraIS.lblTipoEntidad')}</LabelConAyuda>
          <select
            id="entidad-is"
            value={tipo?.tipoEntidad ?? ''}
            onChange={e => setEntidadSel(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
          >
            {tiposAnio.map(op => (
              <option key={op.tipoEntidad} value={op.tipoEntidad}>{op.tipoEntidad}</option>
            ))}
          </select>
          {tipo?.requisitoFacturacion && (
            <p className="text-xs text-muted-foreground">
              {t('calculadoraIS.requisito').replace('{texto}', tipo.requisitoFacturacion)}
            </p>
          )}
        </div>

        <div className="max-w-xs space-y-2">
          <LabelConAyuda htmlFor="base-is" ayuda={GUIA_IS.baseIs!}>{t('calculadoraIS.lblBase')}</LabelConAyuda>
          <Input
            id="base-is"
            type="number"
            min="0"
            step="0.01"
            placeholder="50000"
            value={base}
            onChange={e => setBase(e.target.value)}
          />
        </div>

        {cuota !== null && baseImponible !== null && tipo && (
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadoraIS.resTipo')}</dt>
              <dd className="text-lg font-semibold">{tipo.tipoPct.toLocaleString('es-ES')}%</dd>
            </div>
            <div className="rounded-lg border border-primary/50 bg-primary/5 p-3">
              <dt className="text-xs text-muted-foreground">{t('calculadoraIS.resCuota')}</dt>
              <dd className="text-lg font-bold text-primary">{eur(cuota)}</dd>
            </div>
          </dl>
        )}

        {tipo?.notas && (
          <p className="text-xs text-muted-foreground">{tipo.notas}</p>
        )}
      </CardContent>
    </Card>
  )
}
