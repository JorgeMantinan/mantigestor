'use client'

import { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import {
  Receipt, TrendingUp, TrendingDown, PiggyBank, Calendar, BadgeCheck,
  Building2, FileText, Calculator, ArrowRight, AlertTriangle
} from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { proximosPlazos, getCalendarioFiscal } from '@mantigestor/utils'
import { GUIAS_PERFIL, type GuiaPerfil } from '@/lib/fiscal/guias-perfil'
import { useLanguage } from '@/contexts/language-context'
import { type Idioma } from '@/lib/i18n'

/** Locale de fechas según el idioma activo (evita pintar meses en español) */
const LOCALES_FECHA: Record<Idioma, string> = {
  es: 'es-ES',
  en: 'en-GB',
  ca: 'ca-ES',
  gl: 'gl-ES',
  eu: 'eu-ES',
}

interface Factura {
  id: string
  tipo: string
  numero: string
  emisorReceptor: string
  nifContraparte: string | null
  fechaEmision: string
  baseImponible: number
  iva: number
  total: number
  estado: string
}

interface Perfil {
  id: string
  nombre: string | null
  email: string
  nif: string | null
  comunidadFiscal: string | null
  perfilFiscal: string | null
}

const formatMoney = (cents: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100)

function fechaISO(f: Factura, locale: string): string {
  const d = new Date(f.fechaEmision)
  return Number.isNaN(d.getTime()) ? f.fechaEmision : d.toLocaleDateString(locale)
}

export function ExpedientePageClient() {
  const { t, idioma } = useLanguage()
  const { perfilActivoId, personas } = usePersonaActiva()
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  const [facturas, setFacturas] = useState<Factura[]>([])
  const [loading, setLoading] = useState(true)
  const [hayGestion, setHayGestion] = useState(false)
  const getSupabase = useCallback(() => createClient(), [])

  const currentYear = new Date().getFullYear()

  useEffect(() => {
    const fetchData = async () => {
      const supabase = getSupabase()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { setLoading(false); return }

      let perfilId = user.id
      if (perfilActivoId) {
        perfilId = perfilActivoId
        setHayGestion(true)
      }

      const [{ data: perfilData }, facturasRes] = await Promise.all([
        supabase.from('perfiles').select('*').eq('id', perfilId).maybeSingle(),
        supabase
          .from('facturas')
          .select('*')
          .eq('perfilId', perfilId)
          .gte('fechaEmision', `${currentYear}-01-01`)
          .lt('fechaEmision', `${currentYear + 1}-01-01`)
          .order('fechaEmision', { ascending: false })
          .limit(200),
      ])

      const personaActiva = personas.find(p => p.perfilId === perfilActivoId)
      setPerfil({
        id: perfilId,
        nombre: perfilData?.nombre ?? personaActiva?.nombre ?? null,
        email: personaActiva?.email ?? user.email ?? '',
        nif: perfilData?.nif ?? null,
        comunidadFiscal: perfilData?.comunidadFiscal ?? null,
        perfilFiscal: perfilData?.perfilFiscal ?? null,
      })
      setFacturas((facturasRes.data ?? []) as Factura[])
      setLoading(false)
    }
    fetchData()
  }, [getSupabase, perfilActivoId, personas, currentYear])

  const ingresos = facturas.filter(f => f.tipo === 'ingreso')
  const gastos = facturas.filter(f => f.tipo === 'gasto')
  const totalIngresos = ingresos.reduce((s, f) => s + f.total, 0)
  const totalGastos = gastos.reduce((s, f) => s + f.total, 0)
  const ivaRepercutido = ingresos.reduce((s, f) => s + Math.round(f.baseImponible * (f.iva / 100)), 0)
  const ivaSoportado = gastos.reduce((s, f) => s + Math.round(f.baseImponible * (f.iva / 100)), 0)
  const ivaNeto = ivaRepercutido - ivaSoportado
  const beneficio = totalIngresos - totalGastos

  const perfilFiscalKey = (perfil?.perfilFiscal ?? 'autonomo') as keyof typeof GUIAS_PERFIL
  const guia: GuiaPerfil =
    GUIAS_PERFIL[perfilFiscalKey] ??
    GUIAS_PERFIL.autonomo ??
    { titulo: 'Autónomo / Freelance', descripcion: '', obligaciones: [], consejos: [], modelosRelevantes: [] }

  const calendario = getCalendarioFiscal(currentYear)
  const plazos = proximosPlazos(
    calendario.map(f => ({ modeloNumero: f.modelo, periodo: f.descripcion, fechaLimiteReferencia: f.fechaLimite })),
    new Date(),
    45,
  )

  const etiquetaEstado = (estado: string) => {
    if (estado === 'pendiente') return t('facturas.pendiente')
    if (estado === 'pagada') return t('facturas.pagada')
    if (estado === 'vencida') return t('facturas.vencida')
    return estado
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10">
            <Building2 className="h-7 w-7 text-primary" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-heading font-bold tracking-tight">
                {perfil?.nombre || (hayGestion ? t('expediente.personaGestionada') : t('expediente.miExpediente'))}
              </h1>
              {hayGestion && (
                <span className="rounded-full bg-purple-500/10 px-2.5 py-0.5 text-xs font-medium text-purple-700">
                  {t('expediente.gestionando')}
                </span>
              )}
            </div>
            <p className="text-muted-foreground">
              {perfil?.nif ? `NIF ${perfil.nif} · ` : ''}
              {perfil?.comunidadFiscal ? `${perfil.comunidadFiscal} · ` : ''}
              {guia.titulo} · {t('expediente.expedienteFiscal').replace('{anyo}', String(currentYear))}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/gestoria/facturas/nueva">
            <Button size="sm">
              <FileText className="mr-1.5 h-4 w-4" /> {t('facturas.nuevaFactura')}
            </Button>
          </Link>
          <Link href="/fiscal">
            <Button variant="outline" size="sm">
              <Calculator className="mr-1.5 h-4 w-4" /> {t('expediente.calculadoras')}
            </Button>
          </Link>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground py-6 text-center">{t('expediente.cargando')}</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{t('expediente.ingresos').replace('{anyo}', String(currentYear))}</CardTitle>
                <TrendingUp className="h-4 w-4 text-green-600" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-600">{formatMoney(totalIngresos)}</div>
                <p className="text-xs text-muted-foreground">{t('expediente.facturasEmitidas').replace('{n}', String(ingresos.length))}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{t('expediente.gastos').replace('{anyo}', String(currentYear))}</CardTitle>
                <TrendingDown className="h-4 w-4 text-red-600" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-red-600">{formatMoney(totalGastos)}</div>
                <p className="text-xs text-muted-foreground">{t('expediente.facturasRecibidas').replace('{n}', String(gastos.length))}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{t('expediente.ivaNeto')}</CardTitle>
                <Receipt className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${ivaNeto >= 0 ? 'text-red-600' : 'text-green-600'}`}>
                  {formatMoney(Math.abs(ivaNeto))}
                </div>
                <p className="text-xs text-muted-foreground">{ivaNeto >= 0 ? t('expediente.aIngresar') : t('expediente.aCompensar')}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{t('expediente.beneficioNeto')}</CardTitle>
                <PiggyBank className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${beneficio >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {formatMoney(beneficio)}
                </div>
                <p className="text-xs text-muted-foreground">{t('expediente.ingresosMenosGastos')}</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <BadgeCheck className="h-5 w-5 text-primary" aria-hidden="true" />
                  <CardTitle className="text-lg">{t('expediente.obligaciones').replace('{perfil}', guia.titulo)}</CardTitle>
                </div>
                <CardDescription>{t('expediente.modelosQuePresentar')}</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {guia.obligaciones.slice(0, 8).map(o => (
                    <li key={o} className="flex items-start gap-2 text-sm">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                      <span>{o}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 border-t pt-3">
                  <p className="text-xs font-medium text-muted-foreground mb-2">{t('expediente.modelosRelevantes')}</p>
                  <div className="flex flex-wrap gap-2">
                    {guia.modelosRelevantes.map(m => {
                      const numero = m.replace('Modelo ', '')
                      return (
                        <Link key={m} href={`/fiscal?seccion=modelo${numero}`}>
                          <Button variant="outline" size="sm">{m}</Button>
                        </Link>
                      )
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    <CardTitle className="text-lg">{t('expediente.proximosVencimientos')}</CardTitle>
                  </div>
                  <Link href="/fiscal">
                    <Button variant="ghost" size="sm">{t('expediente.calendario')} <ArrowRight className="ml-1 h-3 w-3" /></Button>
                  </Link>
                </div>
              </CardHeader>
              <CardContent>
                {plazos.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-4">
                    {t('expediente.sinVencimientos45')}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {plazos.slice(0, 6).map(p => (
                      <li key={p.id} className="flex items-center justify-between rounded-lg border p-3">
                        <div>
                          <p className="text-sm font-medium">
                            {t('expediente.modeloPeriodo')
                              .replace('{modelo}', p.modeloNumero?.replace(/^MOD/, '') ?? '—')
                              .replace('{periodo}', p.periodo ?? '')}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {p.fechaLimiteReferencia.toLocaleDateString(LOCALES_FECHA[idioma], { day: 'numeric', month: 'long' })}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
                            p.diasRestantes <= 7
                              ? 'bg-destructive/10 text-destructive'
                              : p.diasRestantes <= 15
                                ? 'bg-yellow-500/10 text-yellow-700'
                                : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {t('expediente.dias').replace('{n}', String(p.diasRestantes))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  <CardTitle className="text-lg">{t('expediente.facturasDe').replace('{anyo}', String(currentYear))}</CardTitle>
                </div>
                <Link href="/gestoria/facturas">
                  <Button variant="ghost" size="sm">{t('expediente.verTodas')} <ArrowRight className="ml-1 h-3 w-3" /></Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              {facturas.length === 0 ? (
                <div className="text-center py-6">
                  <AlertTriangle className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
                  <p className="mt-2 text-sm text-muted-foreground">
                    {t('expediente.sinFacturas').replace('{anyo}', String(currentYear))}
                  </p>
                  <Link href="/gestoria/facturas/nueva">
                    <Button variant="outline" size="sm" className="mt-3">
                      <FileText className="mr-1 h-3 w-3" /> {t('expediente.anadirFactura')}
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="overflow-hidden rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left">{t('expediente.numero')}</th>
                        <th className="px-3 py-2 text-left">{t('facturas.emisorReceptor')}</th>
                        <th className="px-3 py-2 text-left">{t('common.fecha')}</th>
                        <th className="px-3 py-2 text-right">{t('expediente.base')}</th>
                        <th className="px-3 py-2 text-right">{t('facturas.iva')}</th>
                        <th className="px-3 py-2 text-right">{t('common.total')}</th>
                        <th className="px-3 py-2 text-left">{t('facturas.estado')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {facturas.slice(0, 12).map(f => (
                        <tr key={f.id} className="border-t">
                          <td className="px-3 py-2 font-medium">{f.numero}</td>
                          <td className="px-3 py-2">{f.emisorReceptor}</td>
                          <td className="px-3 py-2 text-muted-foreground">{fechaISO(f, LOCALES_FECHA[idioma])}</td>
                          <td className="px-3 py-2 text-right">{formatMoney(f.baseImponible)}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{f.iva}%</td>
                          <td className={`px-3 py-2 text-right font-medium ${f.tipo === 'ingreso' ? 'text-green-600' : 'text-red-600'}`}>
                            {f.tipo === 'ingreso' ? '+' : '-'}{formatMoney(f.total)}
                          </td>
                          <td className="px-3 py-2">
                            <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{etiquetaEstado(f.estado)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
