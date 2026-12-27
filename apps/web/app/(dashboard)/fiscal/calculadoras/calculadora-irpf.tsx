'use client'

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Calculator } from 'lucide-react'
import {
  calcularCuotaLiquida,
  reduccionRendimientosTrabajoCents,
  deduccionTrabajoCents,
  DEDUCCION_TRABAJO_2025,
  DEDUCCION_TRABAJO_2026,
} from '@mantigestor/utils'
import { LabelConAyuda } from './label-con-ayuda'
import { eur, parseEuros, type DatosFiscales } from './types'
import { useLanguage } from '@/contexts/language-context'

// La guía IRPF (~89 KB con las43 guías fiscales) se carga BAJO DEMANDA:
// el import estático arrastraba el módulo entero al chunk de /fiscal.
type GuiasIrpf = (typeof import('@/lib/fiscal/guia-fiscal'))['GUIA_IRPF']

interface DetalleTramo {
  tramo: number
  desdeCentimos: number
  hastaCentimos: number | null
  baseTramoCentimos: number
  tipoPct: number
  cuotaTramoCentimos: number
}

type GradoDiscapacidad = 'ninguna' | '33' | '65'
type RangoEdad = 'menos65' | '65a75' | 'mas75'

const eurosACentimos = (texto: string): number => Math.round((parseEuros(texto) ?? 0) * 100)

function TablaDetalle({ titulo, detalle }: { titulo: string; detalle: DetalleTramo[] }) {
  const { t } = useLanguage()
  if (!detalle.length) return null
  return (
    <div className="mt-4">
      <p className="text-sm font-medium mb-2">{titulo}</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted-foreground border-b">
            <th className="py-1 font-normal">{t('calculadoraIRPF.tramo')}</th>
            <th className="py-1 font-normal">{t('calculadoraIRPF.baseGravada')}</th>
            <th className="py-1 font-normal">{t('calculadoraIRPF.tipo')}</th>
            <th className="py-1 font-normal text-right">{t('calculadoraIRPF.cuota')}</th>
          </tr>
        </thead>
        <tbody>
          {detalle.map(t => (
            <tr key={t.tramo} className="border-b last:border-0">
              <td className="py-1">{t.tramo}</td>
              <td className="py-1">{eur(t.baseTramoCentimos)}</td>
              <td className="py-1">{t.tipoPct.toLocaleString('es-ES')}%</td>
              <td className="py-1 text-right">{eur(t.cuotaTramoCentimos)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function CalculadoraIrpf({
  datos,
  comunidad,
  datosIniciales,
}: {
  datos: DatosFiscales
  comunidad: string
  datosIniciales?: {
    trabajo?: number
    actividades?: number
    ahorro?: number
    pagosACuenta?: number
    deducciones?: number
  }
}) {
  const [trabajo, setTrabajo] = useState(datosIniciales?.trabajo != null ? String(datosIniciales.trabajo) : '')
  const [actividades, setActividades] = useState(datosIniciales?.actividades != null ? String(datosIniciales.actividades) : '')
  const [ahorro, setAhorro] = useState(datosIniciales?.ahorro != null ? String(datosIniciales.ahorro) : '')
  const [pagosACuenta, setPagosACuenta] = useState(datosIniciales?.pagosACuenta != null ? String(datosIniciales.pagosACuenta) : '')
  const [deduccionesManuales, setDeduccionesManuales] = useState(datosIniciales?.deducciones != null ? String(datosIniciales.deducciones) : '')
  const [aportacionesPension, setAportacionesPension] = useState('')

  const [edad, setEdad] = useState<RangoEdad>('menos65')
  const [conyuge, setConyuge] = useState(false)
  const [hijos, setHijos] = useState('0')
  const [menores3, setMenores3] = useState('0')
  const [ascendientes, setAscendientes] = useState('0')
  const [mayores75, setMayores75] = useState('0')
  const [monoparental, setMonoparental] = useState(false)
  const [discapacidad, setDiscapacidad] = useState<GradoDiscapacidad>('ninguna')
  const [ayudaTerceras, setAyudaTerceras] = useState(false)

  const [guia, setGuia] = useState<GuiasIrpf | null>(null)
  const { t } = useLanguage()
  useEffect(() => {
    let vivo = true
    import('@/lib/fiscal/guia-fiscal').then((m) => {
      if (vivo) setGuia(m.GUIA_IRPF)
    })
    return () => {
      vivo = false
    }
  }, [])

  const minimosTerritorio = useMemo(() => {
    const propios = datos.minimos.filter(m => m.territorio === comunidad)
    if (propios.length) return { filas: propios, esReferenciaEstatal: false }
    const estatales = datos.minimos.filter(m => m.territorio.toLowerCase().includes('estatal'))
    return { filas: estatales, esReferenciaEstatal: true }
  }, [datos.minimos, comunidad])

  const imp = (conceptoExacto: string): number =>
    minimosTerritorio.filas.find(f => f.concepto === conceptoExacto)?.importeEur ?? 0

  const impContiene = (fragmento: string): number =>
    minimosTerritorio.filas.find(f => f.concepto.includes(fragmento))?.importeEur ?? 0

  const numACentimos = (n: number): number => Math.round(n * 100)

  const desgloseMinimo = useMemo(() => {
    const componentes: Array<{ etiqueta: string; centimos: number }> = []
    const factorMono = monoparental ? 1.5 : 1

    componentes.push({ etiqueta: t('calculadoraIRPF.minContribuyente'), centimos: numACentimos(imp('Mínimo del contribuyente, general')) })
    if (edad !== 'menos65') {
      componentes.push({ etiqueta: t('calculadoraIRPF.minMayor65'), centimos: numACentimos(imp('Incremento mínimo contribuyente, mayor de 65 años')) })
    }
    if (edad === 'mas75') {
      componentes.push({ etiqueta: t('calculadoraIRPF.minMayor75'), centimos: numACentimos(imp('Incremento adicional mínimo contribuyente, mayor de 75 años')) })
    }

    const nHijos = Math.max(0, parseInt(hijos, 10) || 0)
    if (nHijos > 0) {
      const importesHijos = [
        imp('Mínimo por descendiente, 1º'),
        imp('Mínimo por descendiente, 2º'),
        imp('Mínimo por descendiente, 3º'),
      ]
      const cuarto = imp('Mínimo por descendiente, 4º y siguientes')
      let suma = 0
      for (let i = 0; i < nHijos; i++) suma += i < 3 ? (importesHijos[i] ?? 0) : cuarto
      const etiquetaHijos = t('calculadoraIRPF.minDescendientes').replace('{n}', String(nHijos))
      componentes.push({ etiqueta: monoparental ? `${etiquetaHijos}, ${t('calculadoraIRPF.familiaMonoparental')}` : etiquetaHijos, centimos: numACentimos(suma * factorMono) })

      const nMenores3 = Math.min(Math.max(0, parseInt(menores3, 10) || 0), nHijos)
      if (nMenores3 > 0) {
        componentes.push({ etiqueta: t('calculadoraIRPF.minMenores3').replace('{n}', String(nMenores3)), centimos: numACentimos(imp('Incremento por descendiente menor de 3 años') * nMenores3 * factorMono) })
      }
    }

    if (conyuge) {
      const valorConyuge = impContiene('ónyuge')
      if (valorConyuge > 0) componentes.push({ etiqueta: t('calculadoraIRPF.minConyuge'), centimos: numACentimos(valorConyuge) })
    }

    const nAscendientes = Math.max(0, parseInt(ascendientes, 10) || 0)
    if (nAscendientes > 0) {
      const nMayores75 = Math.min(Math.max(0, parseInt(mayores75, 10) || 0), nAscendientes)
      const baseAscendente = imp('Mínimo por ascendiente (mayor 65 años o con discapacidad)')
      const sumaAsc =
        baseAscendente * (nAscendientes - nMayores75) +
        (baseAscendente + imp('Incremento por ascendiente mayor de 75 años')) * nMayores75
      const etiquetaAsc = t('calculadoraIRPF.minAscendientes').replace('{n}', String(nAscendientes))
      componentes.push({ etiqueta: monoparental ? `${etiquetaAsc}, ${t('calculadoraIRPF.familiaMonoparental')}` : etiquetaAsc, centimos: numACentimos(sumaAsc * factorMono) })
    }

    if (discapacidad === '65') {
      componentes.push({ etiqueta: t('calculadoraIRPF.minDiscapacidad65'), centimos: numACentimos(impContiene('grado ≥65%')) })
      if (ayudaTerceras) {
        componentes.push({ etiqueta: t('calculadoraIRPF.minAyudaTerceras'), centimos: numACentimos(impContiene('Incremento por ayuda de terceras personas')) })
      }
    } else if (discapacidad === '33') {
      componentes.push({ etiqueta: t('calculadoraIRPF.minDiscapacidad33'), centimos: numACentimos(impContiene('grado ≥33%')) })
    }

    return componentes
    // eslint-disable-next-line react-hooks/exhaustive-deps -- imp/impContiene cierran sobre los estados ya listados; incluir las funciones (nuevas en cada render) anularía el memo
  }, [edad, hijos, menores3, ascendientes, mayores75, monoparental, conyuge, discapacidad, ayudaTerceras, minimosTerritorio, t])

  const resultado = useMemo(() => {
    try {
      const trabajoCents = eurosACentimos(trabajo)
      const reduccion = trabajoCents > 0 ? reduccionRendimientosTrabajoCents(trabajoCents) : 0
      // Reducción por aportaciones a planes de pensiones (límite general 1.500€, máximo 8.000€ con seguros)
      const aportacionesCents = eurosACentimos(aportacionesPension)
      const LIMITE_PENSION_MAXIMO = 8_000_00 // 8.000€ con seguros de dependencia
      const reduccionPension = Math.min(aportacionesCents, LIMITE_PENSION_MAXIMO)
      const baseGeneral = Math.max(0, trabajoCents - reduccion - reduccionPension) + eurosACentimos(actividades)

      const escalasGenerales = [datos.escalaEstatal, datos.escalaAutonomica].filter(
        (e): e is NonNullable<typeof e> => e !== null
      )
      if (!escalasGenerales.length) return { error: t('calculadoraIRPF.errorSinEscalaTerritorio') } as const

      const escalaAhorroForal = datos.escalaAhorroForal
      const escalasAhorro = escalaAhorroForal ? [escalaAhorroForal] : undefined

      // Deducción DA 61ª LIRPF (Ley 5/2025): reduce cuota íntegra para rentas bajas
      const deduccionParams = datos.taxYear >= 2026 ? DEDUCCION_TRABAJO_2026 : DEDUCCION_TRABAJO_2025
      const trabajoIntegroCents = eurosACentimos(trabajo)
      const deduccionTrabajo = deduccionTrabajoCents(trabajoIntegroCents, deduccionParams)
      const deduccionesManualesCents = eurosACentimos(deduccionesManuales)
      const totalDeduccionesCents = deduccionesManualesCents + deduccionTrabajo

      return {
        reduccionTrabajoCents: reduccion,
        reduccionPensionCents: reduccionPension,
        deduccionTrabajoCents: deduccionTrabajo,
        resultado: calcularCuotaLiquida({
          baseGeneralCents: baseGeneral,
          baseAhorroCents: eurosACentimos(ahorro),
          minimoPersonalYFamiliarCents: desgloseMinimo.reduce((acc, c) => acc + c.centimos, 0),
          deduccionesCents: totalDeduccionesCents,
          pagosACuentaCents: eurosACentimos(pagosACuenta),
          escalasGenerales,
          escalasAhorro,
        }),
        error: null,
      } as const
    } catch (e) {
      return { error: e instanceof Error ? e.message : t('calculadoraIRPF.errorCalculo'), resultado: null, reduccionTrabajoCents: 0, reduccionPensionCents: 0, deduccionTrabajoCents: 0 } as const
    }
  }, [trabajo, actividades, ahorro, pagosACuenta, deduccionesManuales, aportacionesPension, desgloseMinimo, datos.escalaEstatal, datos.escalaAutonomica, datos.escalaAhorroForal, datos.taxYear, t])

  const sinEscalas = !datos.escalaEstatal && !datos.escalaAutonomica

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('calculadoraIRPF.titulo').replace('{year}', String(datos.taxYear))}</CardTitle>
        <CardDescription>
          {t('calculadoraIRPF.descripcion')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <p className="text-sm font-medium">{t('calculadoraIRPF.rentas')}</p>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="irpf-trabajo" ayuda={guia?.trabajo}>{t('calculadoraIRPF.rendimientoTrabajo')}</LabelConAyuda>
              <Input id="irpf-trabajo" type="number" min="0" step="0.01" placeholder="25000" value={trabajo} onChange={e => setTrabajo(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="irpf-actividades" ayuda={guia?.actividades}>{t('calculadoraIRPF.actividadesEconomicas')}</LabelConAyuda>
              <Input id="irpf-actividades" type="number" min="0" step="0.01" placeholder="0" value={actividades} onChange={e => setActividades(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="irpf-ahorro" ayuda={guia?.ahorro}>{t('calculadoraIRPF.baseLiquidableAhorro')}</LabelConAyuda>
              <Input id="irpf-ahorro" type="number" min="0" step="0.01" placeholder="0" value={ahorro} onChange={e => setAhorro(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="irpf-deducciones" ayuda={guia?.deduccionesManuales}>{t('calculadoraIRPF.deduccionesEstimadas')}</LabelConAyuda>
              <Input id="irpf-deducciones" type="number" min="0" step="0.01" placeholder="0" value={deduccionesManuales} onChange={e => setDeduccionesManuales(e.target.value)} />
            </div>
            <div className="space-y-2">
              <LabelConAyuda htmlFor="irpf-pagos" ayuda={guia?.pagosACuenta}>{t('calculadoraIRPF.retencionesPagos')}</LabelConAyuda>
              <Input id="irpf-pagos" type="number" min="0" step="0.01" placeholder="0" value={pagosACuenta} onChange={e => setPagosACuenta(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="irpf-pension">{t('calculadoraIRPF.aportacionesPension')}</Label>
              <Input id="irpf-pension" type="number" min="0" step="0.01" placeholder="0" value={aportacionesPension} onChange={e => setAportacionesPension(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t('calculadoraIRPF.limitePension')}</p>
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium">{t('calculadoraIRPF.minimoPersonalFamiliar')}</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-2">
                <LabelConAyuda htmlFor="irpf-edad" ayuda={guia?.edad}>{t('calculadoraIRPF.edadContribuyente')}</LabelConAyuda>
                <select
                  id="irpf-edad"
                  value={edad}
                  onChange={e => setEdad(e.target.value as RangoEdad)}
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                >
                  <option value="menos65">{t('calculadoraIRPF.edadMenos65')}</option>
                  <option value="65a75">{t('calculadoraIRPF.edadEntre65y75')}</option>
                  <option value="mas75">{t('calculadoraIRPF.edadMas75')}</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="irpf-discapacidad">{t('calculadoraIRPF.discapacidadLabel')}</Label>
                <select
                  id="irpf-discapacidad"
                  value={discapacidad}
                  onChange={e => setDiscapacidad(e.target.value as GradoDiscapacidad)}
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                >
                  <option value="ninguna">{t('calculadoraIRPF.discapacidadNinguna')}</option>
                  <option value="33">{t('calculadoraIRPF.discapacidad33')}</option>
                  <option value="65">{t('calculadoraIRPF.discapacidad65')}</option>
                </select>
              </div>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="irpf-hijos" ayuda={guia?.hijos}>{t('calculadoraIRPF.descendientes')}</LabelConAyuda>
                <Input id="irpf-hijos" type="number" min="0" max="10" value={hijos} onChange={e => setHijos(e.target.value)} />
              </div>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="irpf-menores3" ayuda={guia?.menores3}>{t('calculadoraIRPF.menores3')}</LabelConAyuda>
                <Input id="irpf-menores3" type="number" min="0" max="10" value={menores3} onChange={e => setMenores3(e.target.value)} />
              </div>
              <div className="space-y-2">
                <LabelConAyuda htmlFor="irpf-ascendientes" ayuda={guia?.ascendientes}>{t('calculadoraIRPF.ascendientes')}</LabelConAyuda>
                <Input id="irpf-ascendientes" type="number" min="0" max="10" value={ascendientes} onChange={e => setAscendientes(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="irpf-mayores75">{t('calculadoraIRPF.mayores75')}</Label>
                <Input id="irpf-mayores75" type="number" min="0" max="10" value={mayores75} onChange={e => setMayores75(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-col gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={conyuge} onChange={e => setConyuge(e.target.checked)} className="h-4 w-4 accent-[--primary]" />
                {t('calculadoraIRPF.conyugeCargo')}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={monoparental} onChange={e => setMonoparental(e.target.checked)} className="h-4 w-4 accent-[--primary]" />
                {t('calculadoraIRPF.familiaMonoparentalLabel')}
              </label>
              <label className={`flex items-center gap-2 ${discapacidad !== '65' ? 'opacity-50' : ''}`}>
                <input
                  type="checkbox"
                  checked={ayudaTerceras}
                  disabled={discapacidad !== '65'}
                  onChange={e => setAyudaTerceras(e.target.checked)}
                  className="h-4 w-4 accent-[--primary]"
                />
                {t('calculadoraIRPF.ayudaTercerasLabel')}
              </label>
            </div>
            {minimosTerritorio.esReferenciaEstatal && (
              <p className="text-xs text-muted-foreground">
                {t('calculadoraIRPF.sinMinimosPropios').replace('{comunidad}', comunidad)}
              </p>
            )}
          </div>
        </div>

        {(sinEscalas || resultado.error) && (
          <p role="alert" className="text-sm text-destructive">
            {resultado.error ?? t('calculadoraIRPF.sinEscalaTerritorio')}
          </p>
        )}

        {resultado.resultado && (
          <>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadoraIRPF.reduccionTrabajo')}</dt>
                <dd className="text-lg font-semibold">{eur(resultado.reduccionTrabajoCents)}</dd>
              </div>
              {resultado.reduccionPensionCents > 0 && (
                <div className="rounded-lg border p-3">
                  <dt className="text-xs text-muted-foreground">{t('calculadoraIRPF.reduccionPensiones')}</dt>
                  <dd className="text-lg font-semibold">{eur(resultado.reduccionPensionCents)}</dd>
                </div>
              )}
              {resultado.deduccionTrabajoCents > 0 && (
                <div className="rounded-lg border p-3">
                  <dt className="text-xs text-muted-foreground">{t('calculadoraIRPF.deduccionDA61')}</dt>
                  <dd className="text-lg font-semibold">{eur(resultado.deduccionTrabajoCents)}</dd>
                </div>
              )}
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadoraIRPF.minimoPersonalFamiliar')}</dt>
                <dd className="text-lg font-semibold">{eur(desgloseMinimo.reduce((acc, c) => acc + c.centimos, 0))}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadoraIRPF.cuotaIntegra')}</dt>
                <dd className="text-lg font-semibold">{eur(resultado.resultado.cuotaIntegraTotalCents)}</dd>
              </div>
              {resultado.resultado.minoracionMinimoGeneralCents + resultado.resultado.minoracionMinimoAhorroCents > 0 && (
                <div className="rounded-lg border p-3">
                  <dt className="text-xs text-muted-foreground">{t('calculadoraIRPF.minoracionMinimo')}</dt>
                  <dd className="text-lg font-semibold text-green-600">
                    -{eur(resultado.resultado.minoracionMinimoGeneralCents + resultado.resultado.minoracionMinimoAhorroCents)}
                  </dd>
                </div>
              )}
              <div className="rounded-lg border border-primary/50 bg-primary/5 p-3">
                <dt className="text-xs text-muted-foreground">{t('calculadoraIRPF.cuotaLiquida')}</dt>
                <dd className="text-lg font-bold text-primary">{eur(resultado.resultado.cuotaLiquidaCents)}</dd>
                <dd className={`text-xs ${resultado.resultado.cuotaDiferenciaCents <= 0 ? 'text-green-600' : 'text-muted-foreground'}`}>
                  {resultado.resultado.cuotaDiferenciaCents <= 0
                    ? t('calculadoraIRPF.devolucionEstimada').replace('{importe}', eur(Math.abs(resultado.resultado.cuotaDiferenciaCents)))
                    : t('calculadoraIRPF.aIngresar').replace('{importe}', eur(resultado.resultado.cuotaDiferenciaCents))}
                </dd>
              </div>
            </dl>

            <div className="rounded-lg border p-3 text-sm space-y-1">
              <p className="font-medium mb-1">{t('calculadoraIRPF.composicionMinimo')}</p>
              {desgloseMinimo.map(c => (
                <p key={c.etiqueta} className="flex justify-between gap-4 text-muted-foreground">
                  <span>{c.etiqueta}</span>
                  <span>{eur(c.centimos)}</span>
                </p>
              ))}
            </div>

            <TablaDetalle titulo={t('calculadoraIRPF.detalleEscalaEstatal')} detalle={resultado.resultado.detalleGeneral[0]?.detalle ?? []} />
            <TablaDetalle titulo={t('calculadoraIRPF.detalleEscalaAutonomica').replace('{comunidad}', comunidad)} detalle={resultado.resultado.detalleGeneral[1]?.detalle ?? []} />
            <TablaDetalle titulo={t('calculadoraIRPF.detalleBaseAhorro')} detalle={resultado.resultado.detalleAhorro[0]?.detalle ?? []} />

            <p className="text-xs text-muted-foreground">
              {t('calculadoraIRPF.avisoCalculoOrientativo')}
            </p>
          </>
        )}

        {!resultado.resultado && !resultado.error && !sinEscalas && (
          <Button disabled className="gap-2 opacity-60 cursor-default">
            <Calculator className="h-4 w-4" aria-hidden="true" />
            {t('calculadoraIRPF.introduceRentas')}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
