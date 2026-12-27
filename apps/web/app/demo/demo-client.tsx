'use client'

import { useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  Loader2,
  Receipt,
  Landmark,
  Home,
  Users,
  Sparkles,
  ArrowRight,
  Database,
  FileCheck,
} from 'lucide-react'
import { CASOS_DEMO } from '@/lib/demo/casos'
import { useLanguage } from '@/contexts/language-context'

// Claves i18n (no textos): las etiquetas se resuelven con t() al renderizar
const ETIQUETAS_PERFIL_FISCAL: Record<string, string> = {
  autonomo: 'demo.perfilAutonomo',
  sociedad: 'demo.perfilSociedad',
  empleado: 'demo.perfilEmpleado',
  alquilador: 'demo.perfilAlquilador',
}

export default function DemoInicio() {
  const [creando, setCreando] = useState(false)
  const [casoClave, setCasoClave] = useState(CASOS_DEMO[0]?.clave ?? 'lucia-diseno')
  const router = useRouter()
  const { t } = useLanguage()

  const getSupabase = useCallback(() => createClient(), [])

  const caso = CASOS_DEMO.find(c => c.clave === casoClave) ?? CASOS_DEMO[0]
  if (!caso) return null

  const emitidas = caso.facturas.filter(f => f.tipo === 'ingreso').length
  const gastos = caso.facturas.filter(f => f.tipo === 'gasto').length

  const secciones = [
    {
      icon: Receipt,
      titulo: t('demo.facturasEmitidas').replace('{n}', String(emitidas)),
      descripcion: t('demo.facturasEmitidasDesc'),
      visible: emitidas > 0,
    },
    {
      icon: Landmark,
      titulo: t('demo.gastosDeducibles').replace('{n}', String(gastos)),
      descripcion: t('demo.gastosDeduciblesDesc'),
      visible: gastos > 0,
    },
    {
      icon: Home,
      titulo: t('demo.propiedadesAlquiler').replace('{n}', String(caso.propiedades.length)),
      descripcion: t('demo.propiedadesAlquilerDesc'),
      visible: caso.propiedades.length > 0,
    },
    {
      icon: Users,
      titulo: t('demo.nominas').replace('{n}', String(caso.nominas.length)),
      descripcion: t('demo.nominasDesc'),
      visible: caso.nominas.length > 0,
    },
    {
      icon: FileCheck,
      titulo: t('demo.modelosGenerados'),
      descripcion: t('demo.modelosGeneradosDesc'),
      visible: true,
    },
  ].filter(s => s.visible)

  const crearDemo = async () => {
    setCreando(true)
    try {
      const res = await fetch('/api/demo/crear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caso: casoClave }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        toast.error(data?.error ?? t('demo.errorCrearSesion'))
        return
      }
      const data = await res.json()
      if (!data.email || !data.password) {
        toast.error(t('demo.errorCredenciales'))
        return
      }
      const { error: authError } = await getSupabase().auth.signInWithPassword({
        email: data.email,
        password: data.password,
      })
      if (authError) {
        toast.error(t('demo.errorLogin').replace('{error}', authError.message))
        return
      }
      toast.success(t('demo.exitoCreado').replace('{usuario}', data.usuario ?? caso.nombre))
      router.push('/dashboard')
    } catch {
      toast.error(t('demo.errorConexion'))
    } finally {
      setCreando(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-col items-center gap-4 py-8 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Sparkles className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="text-3xl font-heading font-bold tracking-tight">
          {t('demo.titulo')}
        </h1>
        <p className="max-w-xl text-muted-foreground">
          {t('demo.descripcion')
            .replace('{nombre}', caso.nombre)
            .replace('{actividad}', caso.actividad.toLowerCase())}
        </p>
        <Button size="lg" className="text-base px-8" onClick={() => void crearDemo()} disabled={creando}>
          {creando ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" />
              {t('demo.botonCreando')}
            </>
          ) : (
            <>
              <Database className="mr-2 h-5 w-5" aria-hidden="true" />
              {t('demo.botonExplorar')}
            </>
          )}
        </Button>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
          {t('demo.redirigiendo')}
        </p>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold">{t('demo.eligePerfil')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {CASOS_DEMO.map(c => {
            const claveEtiqueta = ETIQUETAS_PERFIL_FISCAL[c.perfilFiscal]
            return (
              <button
                key={c.clave}
                type="button"
                onClick={() => setCasoClave(c.clave)}
                className={`rounded-lg border p-4 text-left transition-colors ${
                  c.clave === casoClave
                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                    : 'hover:border-primary/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{c.nombre}</p>
                  <Badge variant="outline">{claveEtiqueta ? t(claveEtiqueta) : c.perfilFiscal}</Badge>
                </div>
                <p className="mt-0.5 text-xs font-medium text-muted-foreground">{c.actividad}</p>
                <p className="mt-1 text-xs text-muted-foreground">{c.descripcion}</p>
              </button>
            )
          })}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-primary" aria-hidden="true" />
            {t('demo.verasCon').replace('{nombre}', caso.nombre)}
          </CardTitle>
          <CardDescription>{caso.descripcion}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {secciones.map(s => (
            <div key={s.titulo} className="flex gap-3 rounded-lg border p-4">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <s.icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-medium">{s.titulo}</p>
                <p className="text-xs text-muted-foreground">{s.descripcion}</p>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex items-center justify-center gap-2 rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
        <Badge variant="outline" className="shrink-0">{t('demo.demoBadge')}</Badge>
        {t('demo.datosFicticios')}
      </div>
    </div>
  )
}
