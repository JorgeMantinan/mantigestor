'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  ChevronRight,
  ChevronLeft,
  CheckCircle,
  Circle,
  Briefcase,
  Building2,
  Euro,
  User,
  ClipboardList,
  FileText,
  Shield,
  Calculator,
  Calendar,
} from 'lucide-react'
import { useLanguage } from '@/contexts/language-context'

const PASOS = [
  { titulo: 'primerTrimestre.pasoActividad', icono: Briefcase },
  { titulo: 'primerTrimestre.pasoClientes', icono: Building2 },
  { titulo: 'primerTrimestre.pasoIngresos', icono: Euro },
  { titulo: 'primerTrimestre.pasoDatos', icono: User },
  { titulo: 'primerTrimestre.pasoProximosPasos', icono: ClipboardList },
]

const TIPOS_ACTIVIDAD = [
  { id: 'servicios_profesionales', label: 'primerTrimestre.tipoServicios', desc: 'primerTrimestre.tipoServiciosDesc' },
  { id: 'comercio', label: 'primerTrimestre.tipoComercio', desc: 'primerTrimestre.tipoComercioDesc' },
  { id: 'hosteleria', label: 'primerTrimestre.tipoHosteleria', desc: 'primerTrimestre.tipoHosteleriaDesc' },
  { id: 'construccion', label: 'primerTrimestre.tipoConstruccion', desc: 'primerTrimestre.tipoConstruccionDesc' },
  { id: 'transporte', label: 'primerTrimestre.tipoTransporte', desc: 'primerTrimestre.tipoTransporteDesc' },
  { id: 'agricultura', label: 'primerTrimestre.tipoAgricultura', desc: 'primerTrimestre.tipoAgriculturaDesc' },
  { id: 'otra', label: 'primerTrimestre.tipoOtra', desc: 'primerTrimestre.tipoOtraDesc' },
]

const COMUNIDADES_AUTONOMAS = [
  'Andalucía', 'Aragón', 'Asturias', 'Baleares', 'Canarias', 'Cantabria',
  'Castilla y León', 'Castilla-La Mancha', 'Cataluña', 'Extremadura',
  'Galicia', 'La Rioja', 'Madrid', 'Murcia', 'Navarra', 'País Vasco',
  'Valencia',
]

const CHECKLIST = [
  { texto: 'primerTrimestre.checkAltaHacienda', icono: FileText, urgencia: 'alta' as const },
  { texto: 'primerTrimestre.checkAltaSegSocial', icono: Shield, urgencia: 'alta' as const },
  { texto: 'primerTrimestre.checkRegimenIva', icono: Calculator, urgencia: 'media' as const },
  { texto: 'primerTrimestre.checkMetodoIrpf', icono: Calculator, urgencia: 'media' as const },
  { texto: 'primerTrimestre.checkCuentaBancaria', icono: Building2, urgencia: 'baja' as const },
  { texto: 'primerTrimestre.checkAsesorFiscal', icono: User, urgencia: 'baja' as const },
  { texto: 'primerTrimestre.checkPlazosTrimestre', icono: Calendar, urgencia: 'alta' as const },
]

const URGENCIA_COLORS = {
  alta: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
  media: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200',
  baja: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
}

const URGENCIA_CLAVE = {
  alta: 'primerTrimestre.urgenciaAlta',
  media: 'primerTrimestre.urgenciaMedia',
  baja: 'primerTrimestre.urgenciaBaja',
} as const

export default function PrimerTrimestrePage() {
  const { t } = useLanguage()
  const [paso, setPaso] = useState(0)
  const [actividad, setActividad] = useState('')
  const [vendeEmpresas, setVendeEmpresas] = useState<boolean | null>(null)
  const [ingresosAnuales, setIngresosAnuales] = useState('')
  const [nif, setNif] = useState('')
  const [fechaInicio, setFechaInicio] = useState('')
  const [comunidad, setComunidad] = useState('')
  const [checklist, setChecklist] = useState<Record<number, boolean>>({})

  const toggleCheck = (idx: number) => {
    setChecklist(prev => ({ ...prev, [idx]: !prev[idx] }))
  }

  const ingresosNum = parseFloat(ingresosAnuales) || 0

  const getRegimenRecomendado = () => {
    if (ingresosNum <= 0) return null
    if (ingresosNum < 120000) return 'primerTrimestre.regimenSimplificado'
    return 'primerTrimestre.regimenGeneral'
  }

  const getMetodoIrpf = () => {
    if (ingresosNum <= 0) return null
    if (ingresosNum < 60000 && actividad !== 'servicios_profesionales') return 'primerTrimestre.metodoObjetiva'
    return 'primerTrimestre.metodoDirecta'
  }

  const regimenRecomendado = getRegimenRecomendado()
  const metodoIrpf = getMetodoIrpf()
  const pasoActual = PASOS[paso]
  const tipoActividad = TIPOS_ACTIVIDAD.find(a => a.id === actividad)

  const siguiente = () => setPaso(p => Math.min(p + 1, PASOS.length - 1))
  const anterior = () => setPaso(p => Math.max(p - 1, 0))

  const puedeAvanzar = () => {
    switch (paso) {
      case 0: return !!actividad
      case 1: return vendeEmpresas !== null
      case 2: return ingresosNum > 0
      case 3: return !!nif && !!fechaInicio && !!comunidad
      default: return true
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t('primerTrimestre.titulo')}</h1>
        <p className="text-muted-foreground">
          {t('primerTrimestre.subtitulo')}
        </p>
      </div>

      {/* Progress bar */}
      <div className="flex items-center gap-2">
        {PASOS.map((p, i) => (
          <div key={i} className="flex items-center flex-1">
            <div className={`flex items-center gap-2 ${i <= paso ? 'text-primary' : 'text-muted-foreground'}`}>
              {i < paso ? (
                <CheckCircle className="h-5 w-5 shrink-0" />
              ) : i === paso ? (
                <p.icono className="h-5 w-5 shrink-0" />
              ) : (
                <Circle className="h-5 w-5 shrink-0" />
              )}
              <span className="text-xs font-medium hidden sm:inline">{t(p.titulo)}</span>
            </div>
            {i < PASOS.length - 1 && (
              <div className={`flex-1 h-0.5 mx-2 ${i < paso ? 'bg-primary' : 'bg-muted'}`} />
            )}
          </div>
        ))}
      </div>

      {/* Step content */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {(() => {
              const Icon = PASOS[paso]?.icono ?? Circle
              return <Icon className="h-5 w-5" />
            })()}
            {t('primerTrimestre.pasoDe').replace('{n}', String(paso + 1))} {pasoActual ? t(pasoActual.titulo) : ''}
          </CardTitle>
          <CardDescription>
            {paso === 0 && t('primerTrimestre.descPaso0')}
            {paso === 1 && t('primerTrimestre.descPaso1')}
            {paso === 2 && t('primerTrimestre.descPaso2')}
            {paso === 3 && t('primerTrimestre.descPaso3')}
            {paso === 4 && t('primerTrimestre.descPaso4')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Paso 0: Tipo de actividad */}
          {paso === 0 && (
            <div className="space-y-3">
              {TIPOS_ACTIVIDAD.map(op => (
                <button
                  key={op.id}
                  onClick={() => setActividad(op.id)}
                  className={`w-full text-left rounded-lg border p-4 transition-colors ${
                    actividad === op.id
                      ? 'border-primary bg-primary/5'
                      : 'hover:bg-muted'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{t(op.label)}</p>
                      <p className="text-sm text-muted-foreground">{t(op.desc)}</p>
                    </div>
                    {actividad === op.id && (
                      <CheckCircle className="h-5 w-5 text-primary shrink-0" />
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Paso 1: Clientes */}
          {paso === 1 && (
            <div className="space-y-3">
              <button
                onClick={() => setVendeEmpresas(true)}
                className={`w-full text-left rounded-lg border p-4 transition-colors ${
                  vendeEmpresas === true
                    ? 'border-primary bg-primary/5'
                    : 'hover:bg-muted'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">{t('primerTrimestre.b2bTitulo')}</p>
                    <p className="text-sm text-muted-foreground">
                      {t('primerTrimestre.b2bDesc')}
                    </p>
                  </div>
                  {vendeEmpresas === true && (
                    <CheckCircle className="h-5 w-5 text-primary shrink-0" />
                  )}
                </div>
              </button>
              <button
                onClick={() => setVendeEmpresas(false)}
                className={`w-full text-left rounded-lg border p-4 transition-colors ${
                  vendeEmpresas === false
                    ? 'border-primary bg-primary/5'
                    : 'hover:bg-muted'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">{t('primerTrimestre.b2cTitulo')}</p>
                    <p className="text-sm text-muted-foreground">
                      {t('primerTrimestre.b2cDesc')}
                    </p>
                  </div>
                  {vendeEmpresas === false && (
                    <CheckCircle className="h-5 w-5 text-primary shrink-0" />
                  )}
                </div>
              </button>
            </div>
          )}

          {/* Paso 2: Ingresos */}
          {paso === 2 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="ingresos">{t('primerTrimestre.ingresosLabel')}</Label>
                <Input
                  id="ingresos"
                  type="number"
                  step="1000"
                  min="0"
                  placeholder={t('primerTrimestre.ingresosPlaceholder')}
                  value={ingresosAnuales}
                  onChange={e => setIngresosAnuales(e.target.value)}
                />
              </div>
              {ingresosNum > 0 && (
                <div className="rounded-lg border p-4 space-y-2 bg-muted/30">
                  <p className="text-sm font-medium">{t('primerTrimestre.recomendacionAutomatica')}</p>
                  <div className="space-y-1 text-sm">
                    <p>
                      <span className="text-muted-foreground">{t('primerTrimestre.regimenIvaLabel')}{' '}</span>
                      <Badge variant={regimenRecomendado === 'primerTrimestre.regimenSimplificado' ? 'default' : 'secondary'}>
                        {regimenRecomendado ? t(regimenRecomendado) : ''}
                      </Badge>
                    </p>
                    <p>
                      <span className="text-muted-foreground">{t('primerTrimestre.metodoIrpfLabel')}{' '}</span>
                      <Badge variant={metodoIrpf === 'primerTrimestre.metodoObjetiva' ? 'default' : 'secondary'}>
                        {metodoIrpf ? t(metodoIrpf) : ''}
                      </Badge>
                    </p>
                    {ingresosNum < 120000 && (
                      <p className="text-xs text-muted-foreground mt-2">
                        {t('primerTrimestre.avisoSimplificado')}
                      </p>
                    )}
                    {ingresosNum >= 120000 && (
                      <p className="text-xs text-destructive mt-2">
                        {t('primerTrimestre.avisoGeneral')}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Paso 3: Datos */}
          {paso === 3 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="nif">NIF / CIF</Label>
                <Input
                  id="nif"
                  placeholder={t('primerTrimestre.nifPlaceholder')}
                  value={nif}
                  onChange={e => setNif(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fecha-inicio">{t('primerTrimestre.fechaInicioLabel')}</Label>
                <Input
                  id="fecha-inicio"
                  type="date"
                  value={fechaInicio}
                  onChange={e => setFechaInicio(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="comunidad">{t('primerTrimestre.comunidadLabel')}</Label>
                <select
                  id="comunidad"
                  value={comunidad}
                  onChange={e => setComunidad(e.target.value)}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">{t('primerTrimestre.selecciona')}</option>
                  {COMUNIDADES_AUTONOMAS.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Paso 4: Checklist */}
          {paso === 4 && (
            <div className="space-y-3">
              <div className="rounded-lg border p-4 bg-muted/30 space-y-1">
                <p className="text-sm font-medium">{t('primerTrimestre.resumenTitulo')}</p>
                <p className="text-xs text-muted-foreground">
                  {t('primerTrimestre.resumenActividad').replace('{valor}', tipoActividad ? t(tipoActividad.label) : '')} ·
                  {' '}{vendeEmpresas ? t('primerTrimestre.ventaEmpresas') : t('primerTrimestre.ventaParticulares')} ·
                  {' '}{t('primerTrimestre.resumenIngresos').replace('{importe}', ingresosNum.toLocaleString('es-ES'))} ·
                  {' '}{comunidad}
                </p>
              </div>

              {CHECKLIST.map((item, idx) => {
                const completado = checklist[idx] ?? false
                return (
                  <button
                    key={idx}
                    onClick={() => toggleCheck(idx)}
                    className={`w-full text-left flex items-start gap-3 rounded-lg border p-3 transition-colors ${
                      completado ? 'bg-primary/5 border-primary/30' : 'hover:bg-muted'
                    }`}
                  >
                    <CheckCircle className={`h-5 w-5 shrink-0 mt-0.5 ${completado ? 'text-green-600' : 'text-muted-foreground'}`} />
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm ${completado ? 'line-through text-muted-foreground' : 'font-medium'}`}>
                        {t(item.texto)}
                      </p>
                    </div>
                    <Badge variant="secondary" className={`text-xs shrink-0 ${URGENCIA_COLORS[item.urgencia]}`}>
                      {t(URGENCIA_CLAVE[item.urgencia])}
                    </Badge>
                  </button>
                )
              })}

              <div className="rounded-lg border border-yellow-300 bg-yellow-50 p-4 dark:bg-yellow-950 dark:border-yellow-700">
                <p className="text-sm font-medium text-yellow-800 dark:text-yellow-200">
                  ⏰ {t('primerTrimestre.plazosTitulo')}
                </p>
                <ul className="mt-2 space-y-1 text-xs text-yellow-700 dark:text-yellow-300">
                  <li>• {t('primerTrimestre.plazo036')}</li>
                  <li>• {t('primerTrimestre.plazoReta')}</li>
                  <li>• {t('primerTrimestre.plazo303')}</li>
                  <li>• {t('primerTrimestre.plazo130')}</li>
                </ul>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Navigation */}
      <div className="flex justify-between">
        <Button
          variant="outline"
          onClick={anterior}
          disabled={paso === 0}
        >
          <ChevronLeft className="mr-2 h-4 w-4" />
          {t('common.anterior')}
        </Button>
        {paso < PASOS.length - 1 ? (
          <Button
            onClick={siguiente}
            disabled={!puedeAvanzar()}
          >
            {t('common.siguiente')}
            <ChevronRight className="ml-2 h-4 w-4" />
          </Button>
        ) : (
          <Button
            onClick={() => {
              setPaso(0)
              setActividad('')
              setVendeEmpresas(null)
              setIngresosAnuales('')
              setNif('')
              setFechaInicio('')
              setComunidad('')
              setChecklist({})
            }}
          >
            {t('primerTrimestre.empezarDeNuevo')}
          </Button>
        )}
      </div>
    </div>
  )
}
