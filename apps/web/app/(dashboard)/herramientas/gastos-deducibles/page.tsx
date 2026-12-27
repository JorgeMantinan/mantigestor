'use client'

import { useState, useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { CheckCircle, FileText, AlertCircle } from 'lucide-react'
import { useLanguage } from '@/contexts/language-context'

interface GastoDeducible {
  id: string
  categoria: string
  descripcion: string
  porcentajeDeducible: number
  documentacion: string
  notas?: string
}

/** Los textos son claves del bloque `gastosDeducibles` (se traducen al pintar). */
interface GastoBase {
  id: string
  categoria: string
  descripcion: string
  documentacion: string
  notas?: string
}

const GASTOS_BASE: GastoBase[] = [
  { id: 'suministros-agua', categoria: 'catSuministros', descripcion: 'descAgua', documentacion: 'docAgua' },
  { id: 'suministros-luz', categoria: 'catSuministros', descripcion: 'descElectricidad', documentacion: 'docLuz' },
  { id: 'suministros-gas', categoria: 'catSuministros', descripcion: 'descGas', documentacion: 'docGas' },
  { id: 'suministros-internet', categoria: 'catSuministros', descripcion: 'descInternet', documentacion: 'docInternet', notas: 'notaMixedUse' },
  { id: 'alquiler-local', categoria: 'catAlquiler', descripcion: 'descAlquilerLocal', documentacion: 'docContratoLocal' },
  { id: 'alquiler-vehiculo', categoria: 'catAlquiler', descripcion: 'descAlquilerVehiculo', documentacion: 'docContratoVehiculo' },
  { id: 'material-oficina', categoria: 'catMaterialOficina', descripcion: 'descMaterialOficina', documentacion: 'docCompra' },
  { id: 'material-informatico', categoria: 'catMaterialOficina', descripcion: 'descEquipamientoInformatico', documentacion: 'docCompra', notas: 'notaAmortizable' },
  { id: 'formacion-cursos', categoria: 'catFormacion', descripcion: 'descCursos', documentacion: 'docCertificado' },
  { id: 'formacion-libros', categoria: 'catFormacion', descripcion: 'descLibros', documentacion: 'docCompra' },
  { id: 'seguros-responsabilidad', categoria: 'catSeguros', descripcion: 'descSeguroResponsabilidad', documentacion: 'docPolizaFactura' },
  { id: 'seguros-salud', categoria: 'catSeguros', descripcion: 'descSeguroMedico', documentacion: 'docPolizaRecibo', notas: 'notaSeguroEmpleados' },
  { id: 'profesionales-abogado', categoria: 'catProfesionales', descripcion: 'descAbogados', documentacion: 'docProfesional' },
  { id: 'profesionales-contable', categoria: 'catProfesionales', descripcion: 'descContable', documentacion: 'docProfesional' },
  { id: 'profesionales-perito', categoria: 'catProfesionales', descripcion: 'descPeritos', documentacion: 'docProfesional' },
  { id: 'dietas-comida', categoria: 'catDietas', descripcion: 'descComidas', documentacion: 'docTicketViaje', notas: 'notaDietas' },
  { id: 'dietas-transporte', categoria: 'catDietas', descripcion: 'descTransporteDesplazamientos', documentacion: 'docBilleteViaje' },
  { id: 'transporte-gasolina', categoria: 'catTransporte', descripcion: 'descGasolina', documentacion: 'docGasolinera', notas: 'notaGasolina' },
  { id: 'transporte-peaton', categoria: 'catTransporte', descripcion: 'descTransportePublico', documentacion: 'docBillete' },
  { id: 'transporte-parking', categoria: 'catTransporte', descripcion: 'descParking', documentacion: 'docTicketFactura' },
  { id: 'gastos-financieros', categoria: 'catFinancieros', descripcion: 'descIntereses', documentacion: 'docExtractoContrato' },
  { id: 'gastos-bancarios', categoria: 'catFinancieros', descripcion: 'descComisiones', documentacion: 'docExtracto' },
]

const STORAGE_KEY = 'mantigestor_gastos_deducibles'

export default function GastosDeduciblesPage() {
  const { t } = useLanguage()
  const [seleccionados, setSeleccionados] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set()
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      return raw ? new Set(JSON.parse(raw)) : new Set()
    } catch {
      return new Set()
    }
  })
  const [expandida, setExpandida] = useState<string | null>(null)

  // Gastos con los textos ya traducidos al idioma activo
  const gastos: GastoDeducible[] = useMemo(
    () =>
      GASTOS_BASE.map((g) => ({
        id: g.id,
        categoria: t(`gastosDeducibles.${g.categoria}`),
        descripcion: t(`gastosDeducibles.${g.descripcion}`),
        porcentajeDeducible: 100,
        documentacion: t(`gastosDeducibles.${g.documentacion}`),
        notas: g.notas ? t(`gastosDeducibles.${g.notas}`) : undefined,
      })),
    [t]
  )

  const categorias = useMemo(() => [...new Set(gastos.map((g) => g.categoria))], [gastos])

  const toggle = (id: string) => {
    setSeleccionados(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]))
      return next
    })
  }

  const seleccionadosPorCategoria = useMemo(() => {
    const mapa: Record<string, GastoDeducible[]> = {}
    for (const g of gastos) {
      if (!mapa[g.categoria]) mapa[g.categoria] = []
      mapa[g.categoria]!.push(g)
    }
    return mapa
  }, [gastos])

  const totalSeleccionados = seleccionados.size
  const gastosSeleccionados = gastos.filter(g => seleccionados.has(g.id))

  const resumenPorCategoria = useMemo(() => {
    return categorias.map(cat => {
      const total = gastos.filter(g => g.categoria === cat).length
      const seleccionadosEnCategoria = gastos.filter(g => g.categoria === cat && seleccionados.has(g.id)).length
      return { categoria: cat, total, seleccionados: seleccionadosEnCategoria }
    })
  }, [categorias, gastos, seleccionados])

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t('gastosDeducibles.titulo')}</h1>
        <p className="text-muted-foreground">{t('gastosDeducibles.subtitulo')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('gastosDeducibles.gastosSeleccionados')}</CardDescription>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold text-green-600">{totalSeleccionados}</span>
            <span className="text-sm text-muted-foreground ml-2">
              {t('gastosDeducibles.deTotal').replace('{total}', String(gastos.length))}
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('gastosDeducibles.documentacionNecesaria')}</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {totalSeleccionados > 0
                ? t('gastosDeducibles.tiposDocumento').replace('{count}', String(gastosSeleccionados.length))
                : t('gastosDeducibles.marcaParaVer')}
            </p>
          </CardContent>
        </Card>
      </div>

      {categorias.map(categoria => {
        const gastosDeCategoria = seleccionadosPorCategoria[categoria] ?? []
        const seleccionadosEnCategoria = gastosDeCategoria.filter(g => seleccionados.has(g.id)).length
        const expandidaCategoria = expandida === categoria

        return (
          <Card key={categoria}>
            <CardHeader className="pb-2">
              <button
                className="flex w-full items-center justify-between"
                onClick={() => setExpandida(expandidaCategoria ? null : categoria)}
              >
                <div className="flex items-center gap-3">
                  <CardTitle className="text-sm font-medium">{categoria}</CardTitle>
                  <Badge variant="secondary" className="text-xs">
                    {seleccionadosEnCategoria}/{gastosDeCategoria.length}
                  </Badge>
                </div>
                <svg
                  className={`h-4 w-4 transition-transform ${expandidaCategoria ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </CardHeader>
            {expandidaCategoria && (
              <CardContent>
                <div className="space-y-3">
                  {gastosDeCategoria.map(g => (
                    <div
                      key={g.id}
                      className={`rounded-lg border p-3 transition-colors ${
                        seleccionados.has(g.id) ? 'border-green-200 bg-green-50 dark:bg-green-950 dark:border-green-800' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <Checkbox
                          id={g.id}
                          checked={seleccionados.has(g.id)}
                          onCheckedChange={() => toggle(g.id)}
                          className="mt-0.5"
                        />
                        <div className="flex-1 min-w-0">
                          <label htmlFor={g.id} className="text-sm font-medium cursor-pointer">
                            {g.descripcion}
                          </label>
                          <div className="flex items-center gap-2 mt-1">
                            <Badge variant="outline" className="text-xs">
                              {t('gastosDeducibles.deducible').replace('{pct}', String(g.porcentajeDeducible))}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                            <FileText className="h-3 w-3" />
                            {g.documentacion}
                          </p>
                          {g.notas && (
                            <p className="text-xs text-orange-600 dark:text-orange-400 mt-1 flex items-center gap-1">
                              <AlertCircle className="h-3 w-3" />
                              {g.notas}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            )}
          </Card>
        )
      })}

      {totalSeleccionados > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <CheckCircle className="h-4 w-4 text-green-600" /> {t('gastosDeducibles.tuLista')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {resumenPorCategoria.filter(c => c.seleccionados > 0).map(c => (
                <div key={c.categoria}>
                  <h3 className="text-sm font-medium mb-2">{c.categoria}</h3>
                  <ul className="space-y-1">
                    {gastos.filter(g => g.categoria === c.categoria && seleccionados.has(g.id)).map(g => (
                      <li key={g.id} className="flex items-center justify-between text-sm rounded bg-muted/50 px-3 py-1.5">
                        <span>{g.descripcion}</span>
                        <span className="text-xs text-muted-foreground">{g.documentacion}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <div className="rounded-lg bg-blue-50 p-4 dark:bg-blue-950">
                <p className="text-sm text-blue-800 dark:text-blue-200">
                  <strong>{t('gastosDeducibles.consejoTitulo')}:</strong>{' '}
                  {t('gastosDeducibles.consejoTexto')}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
