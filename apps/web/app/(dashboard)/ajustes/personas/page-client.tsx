'use client'

import { useEffect, useState, useCallback } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Trash2, UserPlus, Users } from 'lucide-react'
import { useLanguage } from '@/contexts/language-context'

type Persona = {
  perfilId: string
  nombre: string | null
  email: string
  rol: string
}

export function PersonasPageClient() {
  const [personas, setPersonas] = useState<Persona[]>([])
  const [cargando, setCargando] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [nuevoEmail, setNuevoEmail] = useState('')
  const [nuevoNombre, setNuevoNombre] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [perfilAEliminar, setPerfilAEliminar] = useState<Persona | null>(null)
  const [invitationLink, setInvitationLink] = useState('')
  const [invitationSent, setInvitationSent] = useState(false)
  const { t } = useLanguage()

  const cargarPersonas = useCallback(async () => {
    try {
      const res = await fetch('/api/fiscal/mis-personas')
      const data = await res.json()
      setPersonas(data.personas ?? [])
    } catch {
      console.error('Error cargando personas')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    cargarPersonas()
  }, [cargarPersonas])

  const handleAsociar = async () => {
    setGuardando(true)
    setError('')
    try {
      const res = await fetch('/api/fiscal/asociar-persona', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: nuevoEmail, nombre: nuevoNombre }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || t('personaSelector.errorAsociar'))
        return
      }
      if (data.emailSent) {
        setDialogOpen(false)
        setNuevoEmail('')
        setNuevoNombre('')
        setCargando(true)
        await cargarPersonas()
      } else {
        setInvitationLink(data.confirmacionLink || data.invitacionLink)
        setInvitationSent(true)
      }
    } catch {
      setError(t('personaSelector.errorRed'))
    } finally {
      setGuardando(false)
    }
  }

  const handleEliminar = async () => {
    if (!perfilAEliminar) return
    try {
      await fetch(`/api/fiscal/desasociar-persona?perfilId=${perfilAEliminar.perfilId}`, {
        method: 'DELETE',
      })
      setPersonas(prev => prev.filter(p => p.perfilId !== perfilAEliminar.perfilId))
    } catch {
      console.error('Error eliminando persona')
    } finally {
      setPerfilAEliminar(null)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-3xl font-heading font-bold tracking-tight">{t('ajustes.personasAsociadas')}</h1>
        <p className="text-muted-foreground">{t('ajustes.subtituloPersonas')}</p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>{t('personas.titulo')}</CardTitle>
            <CardDescription>{t('personas.descripcion')}</CardDescription>
          </div>
          <Button size="sm" className="gap-2" onClick={() => setDialogOpen(true)}>
            <UserPlus className="h-4 w-4" />
            {t('ajustes.asociarPersona')}
          </Button>
        </CardHeader>
        <CardContent>
          {cargando ? (
            <div className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : personas.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Users className="mb-4 h-12 w-12 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">{t('personas.sinPersonas')}</p>
              <p className="text-xs text-muted-foreground/70 mt-1">
                {t('personas.asociaGestionar')}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {personas.map(p => (
                <div
                  key={p.perfilId}
                  className="flex items-center justify-between rounded-lg border p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{p.nombre ?? t('personaSelector.sinNombre')}</p>
                    <p className="text-xs text-muted-foreground truncate">{p.email}</p>
                  </div>
                  <div className="ml-4 flex items-center gap-3">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium capitalize">
                      {p.rol}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setPerfilAEliminar(p)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) { setInvitationLink(''); setInvitationSent(false); } }}>
        <DialogContent>
          {invitationSent && invitationLink ? (
            <>
              <DialogHeader>
                <DialogTitle>{t('personaSelector.invitacionCreada')}</DialogTitle>
                <DialogDescription>
                  {t('personaSelector.comparteEnlace')}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="rounded-md border bg-muted p-3 text-sm break-all font-mono">
                  {invitationLink}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('personaSelector.copiaEnlace')}
                </p>
              </div>
              <DialogFooter>
                <Button onClick={() => { navigator.clipboard.writeText(invitationLink); setDialogOpen(false); setInvitationLink(''); setInvitationSent(false); setCargando(true); cargarPersonas(); }}>
                  {t('personaSelector.copiarCerrar')}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>{t('personaSelector.asociarNueva')}</DialogTitle>
                <DialogDescription>
                  {t('personaSelector.introduceDatos')}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="grid gap-2">
                  <Label htmlFor="asoc-nombre">{t('personaSelector.nombre')}</Label>
                  <Input
                    id="asoc-nombre"
                    value={nuevoNombre}
                    onChange={e => setNuevoNombre(e.target.value)}
                    placeholder="María García"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="asoc-email">{t('personaSelector.email')}</Label>
                  <Input
                    id="asoc-email"
                    type="email"
                    value={nuevoEmail}
                    onChange={e => setNuevoEmail(e.target.value)}
                    placeholder="maria@ejemplo.com"
                    required
                  />
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialogOpen(false)}>
                  {t('common.cancelar')}
                </Button>
                <Button onClick={handleAsociar} disabled={guardando || !nuevoEmail}>
                  {guardando ? t('personaSelector.guardando') : t('personaSelector.asociar')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!perfilAEliminar} onOpenChange={(open) => !open && setPerfilAEliminar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('personas.eliminarTitulo')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('personas.eliminarSeguro1')}{' '}
              <strong>{perfilAEliminar?.nombre ?? perfilAEliminar?.email}</strong>{' '}
              {t('personas.eliminarSeguro2')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancelar')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleEliminar}>{t('common.eliminar')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
