'use client'

import { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Landmark, Plus, Trash2, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react'
import { toast } from 'sonner'
import { useLanguage } from '@/contexts/language-context'

interface CuentaPropia {
  iban: string
  nombre?: string
}

/** Formatea el IBAN en grupos de4 para que se lea mejor */
function formatearIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim()
}

export function CuentasBancariasPageClient() {
  const { t } = useLanguage()
  const [cuentas, setCuentas] = useState<CuentaPropia[]>([])
  const [iban, setIban] = useState('')
  const [nombre, setNombre] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [reclasificando, setReclasificando] = useState(false)

  useEffect(() => {
    let cancelado = false
    fetch('/api/fiscal/cuentas-bancarias')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { data?: CuentaPropia[] } | null) => {
        if (!cancelado && Array.isArray(d?.data)) setCuentas(d.data)
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelado) setCargando(false) })
    return () => { cancelado = true }
  }, [])

  const anadir = useCallback(() => {
    const limpia = iban.replace(/[\s\-._]/g, '').toUpperCase()
    if (limpia.length < 6 || !/^[A-Z0-9]+$/.test(limpia)) {
      setError(t('cuentas.errorIban'))
      return
    }
    if (cuentas.some(c => c.iban === limpia)) {
      setError(t('cuentas.errorDuplicada'))
      return
    }
    setError(null)
    setCuentas(prev => [...prev, { iban: limpia, ...(nombre.trim() ? { nombre: nombre.trim().slice(0, 60) } : {}) }])
    setIban('')
    setNombre('')
  }, [iban, nombre, cuentas, t])

  const eliminar = useCallback((i: number) => {
    setCuentas(prev => prev.filter((_, idx) => idx !== i))
  }, [])

  const guardar = useCallback(async () => {
    setGuardando(true)
    setError(null)
    try {
      const res = await fetch('/api/fiscal/cuentas-bancarias', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cuentas }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ? String(data.error) : t('cuentas.errorGuardar'))
        return
      }
      const data = await res.json() as { data?: CuentaPropia[] }
      if (Array.isArray(data.data)) setCuentas(data.data)
      toast.success(t('cuentas.guardado'))
    } catch {
      setError(t('cuentas.errorConexion'))
    } finally {
      setGuardando(false)
    }
  }, [cuentas, t])

  const reclasificar = useCallback(async () => {
    setReclasificando(true)
    try {
      const res = await fetch('/api/fiscal/cuentas-bancarias/reclasificar', { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(data?.error ? String(data.error) : t('cuentas.errorReclasificar'))
        return
      }
      toast.success(
        t('cuentas.reclasificado')
          .replace('{n}', String(Number(data?.reclasificadas ?? 0)))
          .replace('{m}', String(Number(data?.revertidas ?? 0)))
      )
    } catch {
      toast.error(t('cuentas.errorConexion'))
    } finally {
      setReclasificando(false)
    }
  }, [t])

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10">
          <Landmark className="h-7 w-7 text-primary" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-3xl font-heading font-bold tracking-tight">{t('cuentas.titulo')}</h1>
          <p className="text-muted-foreground">{t('cuentas.subtitulo')}</p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('cuentas.porqueTitulo')}</CardTitle>
          <CardDescription>{t('cuentas.porque')}</CardDescription>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('cuentas.tusCuentas')}</CardTitle>
          <CardDescription>{t('cuentas.descripcion')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="iban">{t('cuentas.ibanLabel')}</Label>
              <Input
                id="iban"
                value={iban}
                onChange={(e) => { setIban(e.target.value); setError(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') anadir() }}
                placeholder={t('cuentas.ibanPlaceholder')}
                autoComplete="off"
                disabled={guardando}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nombre-cuenta">{t('cuentas.nombreLabel')}</Label>
              <Input
                id="nombre-cuenta"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') anadir() }}
                placeholder={t('cuentas.nombrePlaceholder')}
                autoComplete="off"
                disabled={guardando}
              />
            </div>
            <Button onClick={anadir} disabled={guardando || !iban.trim()} className="gap-2">
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('cuentas.anadir')}
            </Button>
          </div>

          {error && (
            <p className="flex items-center gap-1.5 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}

          {cargando ? (
            <p className="text-sm text-muted-foreground">{t('cuentas.cargando')}</p>
          ) : cuentas.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              {t('cuentas.sinCuentas')}
            </p>
          ) : (
            <ul className="space-y-2">
              {cuentas.map((c, i) => (
                <li key={`${c.iban}-${i}`} className="flex items-center justify-between rounded-lg border px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-sm">{formatearIban(c.iban)}</p>
                    {c.nombre && <p className="truncate text-xs text-muted-foreground">{c.nombre}</p>}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => eliminar(i)}
                    disabled={guardando}
                    aria-label={t('cuentas.eliminar')}
                    title={t('cuentas.eliminar')}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void guardar()} disabled={guardando || cargando}>
              {guardando ? t('cuentas.guardando') : t('cuentas.guardar')}
            </Button>
            <Button
              variant="outline"
              onClick={() => void reclasificar()}
              disabled={reclasificando || guardando || cuentas.length === 0}
              className="gap-2"
            >
              <RefreshCw className={`h-4 w-4 ${reclasificando ? 'animate-spin' : ''}`} aria-hidden="true" />
              {reclasificando ? t('cuentas.reclasificando') : t('cuentas.reclasificar')}
            </Button>
          </div>

          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('cuentas.nota')}
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
