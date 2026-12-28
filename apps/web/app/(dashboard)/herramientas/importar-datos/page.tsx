'use client'

import { useState, useRef, useCallback, type ChangeEvent } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { toast, Toaster } from 'sonner'
import { Upload, FileText, Loader2, AlertCircle, CheckCircle2, Table2, ArrowRight } from 'lucide-react'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { useLanguage } from '@/contexts/language-context'
import {
  parsearArchivoImportacion,
  ORIGENES_IMPORTACION,
  type FilaFacturaImportable,
  type OrigenImportacion,
} from '@/lib/importar-datos'

type OrigenSeleccion = 'auto' | OrigenImportacion

function formatMoney(cents: number): string {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100)
}

function etiquetaEstadoFactura(t: (clave: string) => string, estado: string): string {
  if (estado === 'pendiente') return t('facturas.pendiente')
  if (estado === 'pagada') return t('facturas.pagada')
  if (estado === 'vencida') return t('facturas.vencida')
  if (estado === 'en_proceso') return t('kanban.enProceso')
  if (estado === 'parcial') return t('kanban.cobradoParcial')
  if (estado === 'cobrado') return t('kanban.cobrado')
  return estado
}

export default function ImportarDatosPage() {
  const [file, setFile] = useState<File | null>(null)
  const [origen, setOrigen] = useState<OrigenSeleccion>('auto')
  const [resultado, setResultado] = useState<{
    origen: OrigenImportacion
    facturas: FilaFacturaImportable[]
    errores: string[]
  } | null>(null)
  const [leyendo, setLeyendo] = useState(false)
  const [importando, setImportando] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const { perfilActivoId } = usePersonaActiva()
  const { t } = useLanguage()

  const getSupabase = useCallback(() => createClient(), [])

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] ?? null
    setResultado(null)
    setFile(selected)
  }

  const leerArchivo = async () => {
    if (!file) {
      toast.error(t('importarDatos.errorSinArchivo'))
      return
    }
    setLeyendo(true)
    setResultado(null)
    try {
      const res = await parsearArchivoImportacion(file, origen === 'auto' ? undefined : origen)
      setResultado(res)
      if (res.facturas.length === 0) {
        toast.error(res.errores[0] ?? t('importarDatos.errorSinFilas'))
      } else {
        toast.success(t('importarDatos.filasLeidas').replace('{count}', String(res.facturas.length)))
        if (res.errores.length > 0) {
          for (const err of res.errores) toast.warning(err)
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('importarDatos.errorLeer'))
    } finally {
      setLeyendo(false)
    }
  }

  const importar = async () => {
    if (!resultado || resultado.facturas.length === 0) return
    setImportando(true)
    try {
      const { data: { user } } = await getSupabase().auth.getUser()
      if (!user) {
        toast.error(t('importarDatos.errorSesion'))
        return
      }

      const perfilId = perfilActivoId ?? user.id
      const now = new Date().toISOString()

      const inserts = resultado.facturas.map((f, i) => ({
        id: crypto.randomUUID(),
        perfilId,
        numero: f.numero.trim() || `IMP-${Date.now()}-${i + 1}`,
        tipo: f.tipo,
        emisorReceptor: f.emisorReceptor,
        nifContraparte: f.nifContraparte,
        fechaEmision: f.fechaEmision,
        baseImponible: f.baseImponible,
        iva: f.iva,
        total: f.total,
        estado: f.estado,
        categoriaGasto: f.categoriaGasto,
        moneda: 'EUR',
        tipoCambio: 1,
        descuentoPorcentaje: 0,
        createdAt: now,
      }))

      const { error } = await getSupabase().from('facturas').insert(inserts)
      if (error) throw error

      toast.success(t('importarDatos.facturasImportadas').replace('{count}', String(inserts.length)), {
        description: t('importarDatos.facturasImportadasDesc'),
      })
      setResultado(null)
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('importarDatos.errorImportar'))
    } finally {
      setImportando(false)
    }
  }

  const previsualizar = resultado?.facturas.slice(0, 50) ?? []
  const origenDetectado = resultado
    ? ORIGENES_IMPORTACION.find(o => o.id === resultado.origen)?.nombre
    : null

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-3xl font-heading font-bold tracking-tight">{t('importarDatos.titulo')}</h1>
        <p className="text-muted-foreground">
          {t('importarDatos.subtitulo')}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-primary" aria-hidden="true" />
            {t('importarDatos.seleccionarArchivoOrigen')}
          </CardTitle>
          <CardDescription>
            {t('importarDatos.formatosAdmitidos')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="origen-import">{t('importarDatos.origen')}</Label>
              <select
                id="origen-import"
                value={origen}
                onChange={e => setOrigen(e.target.value as OrigenSeleccion)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="auto">{t('importarDatos.autoDetectar')}</option>
                {ORIGENES_IMPORTACION.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.nombre} — {o.descripcion}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="archivo-import">{t('importarDatos.archivo')}</Label>
              <input
                id="archivo-import"
                ref={inputRef}
                type="file"
                accept=".csv,.txt,.xlsx,.xls"
                onChange={handleFileChange}
                className="flex h-10 w-full cursor-pointer items-center rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground file:mr-3 file:rounded file:border-0 file:bg-primary file:px-3 file:py-1 file:text-xs file:font-medium file:text-primary-foreground file:hover:bg-primary/90"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void leerArchivo()} disabled={!file || leyendo}>
              {leyendo ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  {t('importarDatos.leyendo')}
                </>
              ) : (
                <>
                  <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
                  {t('importarDatos.previsualizar')}
                </>
              )}
            </Button>
            {file && (
              <p className="text-xs text-muted-foreground">
                {file.name} · {(file.size / 1024).toFixed(1)} KB
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {resultado && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Table2 className="h-5 w-5 text-primary" aria-hidden="true" />
              {t('facturas.vistaPrevia')}
              {origenDetectado && (
                <span className="ml-2 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                  {origenDetectado}
                </span>
              )}
            </CardTitle>
            <CardDescription>
              {resultado.facturas.length > 0
                ? `${t('importarDatos.listasParaImportar').replace('{count}', String(resultado.facturas.length))}${resultado.facturas.length > 50 ? t('importarDatos.mostrandoPrimeras50') : ''}.`
                : t('importarDatos.ningunaFacturaValida')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {resultado.errores.length > 0 && (
              <div className="space-y-1">
                {resultado.errores.map((err, i) => (
                  <p key={i} className="flex items-start gap-2 text-sm text-amber-600 dark:text-amber-400">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    {err}
                  </p>
                ))}
              </div>
            )}

            {previsualizar.length > 0 && (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-3 py-2 text-left font-medium">{t('importarDatos.numero')}</th>
                      <th className="px-3 py-2 text-left font-medium">{t('facturas.tipo')}</th>
                      <th className="px-3 py-2 text-left font-medium">{t('facturas.emisorReceptor')}</th>
                      <th className="px-3 py-2 text-left font-medium">{t('common.fecha')}</th>
                      <th className="px-3 py-2 text-right font-medium">{t('facturas.base')}</th>
                      <th className="px-3 py-2 text-right font-medium">{t('facturas.iva')}</th>
                      <th className="px-3 py-2 text-right font-medium">{t('common.total')}</th>
                      <th className="px-3 py-2 text-left font-medium">{t('common.estado')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previsualizar.map((f, i) => (
                      <tr key={i} className="border-b last:border-0 hover:bg-muted/30">
                        <td className="px-3 py-2 font-medium">{f.numero || '—'}</td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${f.tipo === 'ingreso' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300'}`}>
                            {f.tipo === 'ingreso' ? t('facturas.ingreso') : t('facturas.gasto')}
                          </span>
                        </td>
                        <td className="px-3 py-2">{f.emisorReceptor}</td>
                        <td className="px-3 py-2">{f.fechaEmision}</td>
                        <td className="px-3 py-2 text-right">{formatMoney(f.baseImponible)}</td>
                        <td className="px-3 py-2 text-right">{f.iva}%</td>
                        <td className="px-3 py-2 text-right font-medium">{formatMoney(f.total)}</td>
                        <td className="px-3 py-2">{etiquetaEstadoFactura(t, f.estado)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <Button onClick={() => void importar()} disabled={importando || resultado.facturas.length === 0}>
              {importando ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  {t('importarFacturasCsv.importando')}
                </>
              ) : (
                <>
                  <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                  {t('importarDatos.importarFacturas').replace('{count}', String(resultado.facturas.length))}
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}
      <Toaster richColors position="top-right" />
    </div>
  )
}
