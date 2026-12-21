'use client'

import { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { History, Undo2, AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { useLanguage } from '@/contexts/language-context'
import { cn } from '@/lib/utils'

interface AccionLista {
  id: string
  herramienta: string
  descripcion: string
  deshacida: boolean
  deshacible: boolean
  creadoEn: string
}

/**
 * Historial de lo que el asistente EJECUTÓ con tu confirmación (#x):
 * cada acción con su descripción y, si es reversible, botón de deshacer
 * (pulsar dos veces = confirmación, como en el resto de la app).
 */
export function AccionesPageClient() {
  const { t, idioma } = useLanguage()
  const [acciones, setAcciones] = useState<AccionLista[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState<string | null>(null)
  const [deshaciendo, setDeshaciendo] = useState(false)

  const cargar = useCallback(async () => {
    setCargando(true)
    setError(null)
    try {
      const res = await fetch(`/api/ia/acciones?idioma=${encodeURIComponent(idioma)}`)
      if (!res.ok) throw new Error('carga')
      const data = await res.json() as { data?: AccionLista[] }
      setAcciones(Array.isArray(data.data) ? data.data : [])
    } catch {
      setError(t('acciones.errorCargar'))
    } finally {
      setCargando(false)
    }
  }, [idioma, t])

  useEffect(() => { void cargar() }, [cargar])

  const deshacer = async (accion: AccionLista) => {
    // Primer clic: pide confirmación (una acción no debería deshacerse a ciegas)
    if (confirmando !== accion.id) {
      setConfirmando(accion.id)
      return
    }
    setConfirmando(null)
    setDeshaciendo(true)
    try {
      const res = await fetch('/api/ia/acciones/deshacer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accionId: accion.id }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(data?.error ? String(data.error) : t('acciones.errorDeshacer'))
        return
      }
      toast.success(data?.mensaje ? String(data.mensaje) : t('acciones.deshecha'))
      await cargar()
    } catch {
      toast.error(t('acciones.errorDeshacer'))
    } finally {
      setDeshaciendo(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10">
          <History className="h-7 w-7 text-primary" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-3xl font-heading font-bold tracking-tight">{t('acciones.titulo')}</h1>
          <p className="text-muted-foreground">{t('acciones.subtitulo')}</p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('acciones.titulo')}</CardTitle>
          <CardDescription>{t('acciones.detalle')}</CardDescription>
        </CardHeader>
        <CardContent>
          {cargando ? (
            <p className="text-sm text-muted-foreground">{t('acciones.cargando')}</p>
          ) : error ? (
            <p className="flex items-center gap-1.5 text-sm text-destructive">
              <AlertCircle className="h-4 w-4" aria-hidden="true" />
              {error}
            </p>
          ) : acciones.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              {t('acciones.vacio')}
            </p>
          ) : (
            <ul className="space-y-2">
              {acciones.map(a => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{a.descripcion}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(a.creadoEn).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
                      {' · '}
                      <span className={cn(
                        'font-medium',
                        a.deshacida ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'
                      )}>
                        {a.deshacida ? t('acciones.deshecha') : t('acciones.ejecutada')}
                      </span>
                    </p>
                  </div>
                  {a.deshacible && !a.deshacida && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 px-2 text-xs"
                      onClick={() => void deshacer(a)}
                      disabled={deshaciendo}
                    >
                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {confirmando === a.id ? t('acciones.confirma') : t('acciones.deshacer')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
