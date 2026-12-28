'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { Search, Users, ArrowUpRight, TrendingUp, TrendingDown, Clock, AlertCircle, BarChart3, AlertTriangle as AlertTriangleIcon, FileText as FileTextIcon } from 'lucide-react'
import { formatoMoneda } from '@/lib/divisas'
import { useLanguage } from '@/contexts/language-context'

interface ClienteResumen {
  perfilId: string
  nombre: string | null
  email: string
  totalIngresos: number
  totalGastos: number
  facturasPendientes: number
  facturasVencidas: number
}

export default function AsesorPage() {
  const { personas } = usePersonaActiva()
  const { t } = useLanguage()
  const [clientes, setClientes] = useState<ClienteResumen[]>([])
  const [loading, setLoading] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const getSupabase = useCallback(() => createClient(), [])

  const clientesGestionados = personas.filter(p => p.tipo === 'gestiono')

  useEffect(() => {
    async function cargarResumenes() {
      setLoading(true)
      const { data: { user } } = await getSupabase().auth.getUser()
      if (!user) { setLoading(false); return }

      const gestionados = personas.filter(p => p.tipo === 'gestiono')
      const resumenes: ClienteResumen[] = []
      const ids = gestionados.map(p => p.perfilId)

      // Una sola consulta batch para todos los gestionados (antes: una por
      // persona → N round-trips secuenciales en el navegador)
      const { data: facturas } = ids.length > 0
        ? await getSupabase()
            .from('facturas')
            .select('perfilId, tipo, total, estado')
            .in('perfilId', ids)
        : { data: null as Array<{ perfilId: string; tipo: string; total: number; estado: string }> | null }

      const porPerfil = new Map<string, { ingresos: number; gastos: number; pendientes: number; vencidas: number }>()
      for (const f of facturas ?? []) {
        let t = porPerfil.get(f.perfilId)
        if (!t) {
          t = { ingresos: 0, gastos: 0, pendientes: 0, vencidas: 0 }
          porPerfil.set(f.perfilId, t)
        }
        if (f.tipo === 'ingreso') t.ingresos += f.total
        if (f.tipo === 'gasto') t.gastos += f.total
        if (f.estado === 'pendiente') t.pendientes++
        if (f.estado === 'vencida') t.vencidas++
      }

      for (const persona of gestionados) {
        const t = porPerfil.get(persona.perfilId)
        resumenes.push({
          perfilId: persona.perfilId,
          nombre: persona.nombre,
          email: persona.email,
          totalIngresos: t?.ingresos ?? 0,
          totalGastos: t?.gastos ?? 0,
          facturasPendientes: t?.pendientes ?? 0,
          facturasVencidas: t?.vencidas ?? 0,
        })
      }

      setClientes(resumenes)
      setLoading(false)
    }

    cargarResumenes()
  }, [personas, getSupabase])

  const filtrados = clientes.filter(c =>
    (c.nombre?.toLowerCase().includes(busqueda.toLowerCase())) ||
    c.email.toLowerCase().includes(busqueda.toLowerCase())
  )

  const totalIngresos = clientes.reduce((s, c) => s + c.totalIngresos, 0)
  const totalGastos = clientes.reduce((s, c) => s + c.totalGastos, 0)
  const totalPendientes = clientes.reduce((s, c) => s + c.facturasPendientes, 0)
  const totalVencidas = clientes.reduce((s, c) => s + c.facturasVencidas, 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-heading font-bold tracking-tight">{t('asesor.vistaConsolidada')}</h1>
          <p className="text-muted-foreground">{t('asesor.resumenClientes')}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/asesor/dashboard-consolidado">
            <Button variant="outline" size="sm">
              <BarChart3 className="h-4 w-4 mr-1" aria-hidden="true" />
              {t('asesor.dashboardConsolidado')}
            </Button>
          </Link>
          <Link href="/asesor/alertas">
            <Button variant="outline" size="sm">
              <AlertTriangleIcon className="h-4 w-4 mr-1" aria-hidden="true" />
              {t('asesor.alertas')}
            </Button>
          </Link>
          <Link href="/asesor/informes">
            <Button variant="outline" size="sm">
              <FileTextIcon className="h-4 w-4 mr-1" aria-hidden="true" />
              {t('nav.informes')}
            </Button>
          </Link>
        </div>
      </div>

      {clientesGestionados.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12">
            <Users className="h-12 w-12 text-muted-foreground" />
            <div className="text-center">
              <p className="font-medium">{t('asesor.sinClientes')}</p>
              <p className="text-sm text-muted-foreground">
                {t('asesor.sinClientesDesc')}
              </p>
            </div>
            <Link href="/ajustes/personas">
              <Button>{t('asesor.gestionarPersonas')}</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* KPIs globales */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Card>
              <CardContent className="pt-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <TrendingUp className="h-4 w-4 text-green-600" />
                  {t('reporteAnual.ingresosTotales')}
                </div>
                <p className="mt-1 text-2xl font-bold text-green-600">{formatoMoneda(totalIngresos / 100, 'EUR')}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <TrendingDown className="h-4 w-4 text-red-600" />
                  {t('reporteAnual.gastosTotales')}
                </div>
                <p className="mt-1 text-2xl font-bold text-red-600">{formatoMoneda(totalGastos / 100, 'EUR')}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Clock className="h-4 w-4 text-yellow-600" />
                  {t('dashboard.pendientes')}
                </div>
                <p className="mt-1 text-2xl font-bold text-yellow-600">{totalPendientes}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <AlertCircle className="h-4 w-4 text-red-600" />
                  {t('kanban.vencidas')}
                </div>
                <p className="mt-1 text-2xl font-bold text-red-600">{totalVencidas}</p>
              </CardContent>
            </Card>
          </div>

          {/* Búsqueda */}
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              placeholder={t('asesor.buscarCliente')}
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
              className="pl-9"
            />
          </div>

          {loading ? (
            <p className="text-muted-foreground">{t('asesor.cargandoResumenes')}</p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filtrados.map(cliente => (
                <Card key={cliente.perfilId} className="hover:shadow-md transition-shadow">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">
                        {cliente.nombre || cliente.email}
                      </CardTitle>
                      <Link href={`/dashboard?perfilActivo=${cliente.perfilId}`}>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t('asesor.verDashboard').replace('{nombre}', cliente.nombre || cliente.email)}>
                          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </Link>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t('dashboard.ingresos')}</span>
                      <span className="font-medium text-green-600">{formatoMoneda(cliente.totalIngresos / 100, 'EUR')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t('dashboard.gastos')}</span>
                      <span className="font-medium text-red-600">{formatoMoneda(cliente.totalGastos / 100, 'EUR')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t('asesor.saldo')}</span>
                      <span className="font-medium">{formatoMoneda((cliente.totalIngresos - cliente.totalGastos) / 100, 'EUR')}</span>
                    </div>
                    <div className="border-t pt-2 flex justify-between text-xs">
                      <span className="text-muted-foreground">{t('dashboard.pendientes')}: {cliente.facturasPendientes}</span>
                      {cliente.facturasVencidas > 0 && (
                        <span className="text-red-600 font-medium">{t('kanban.vencidas')}: {cliente.facturasVencidas}</span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
