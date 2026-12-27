'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { toast, Toaster } from 'sonner'
import { Plus, FileText, Trash2, Pencil, ArrowRight, Loader2, Search } from 'lucide-react'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { useLanguage } from '@/contexts/language-context'

type EstadoProforma = 'borrador' | 'enviada' | 'aceptada' | 'rechazada'

const ESTADOS_PROFORMA: EstadoProforma[] = ['borrador', 'enviada', 'aceptada', 'rechazada']

const COLOR_ESTADO: Record<EstadoProforma, string> = {
  borrador: 'bg-muted text-muted-foreground border',
  enviada: 'bg-blue-100 text-blue-700 border-transparent dark:bg-blue-900 dark:text-blue-300',
  aceptada: 'bg-emerald-100 text-emerald-700 border-transparent dark:bg-emerald-900 dark:text-emerald-300',
  rechazada: 'bg-red-100 text-red-700 border-transparent dark:bg-red-900 dark:text-red-300',
}

interface Proforma {
  id: string
  perfilId: string
  numero: string
  clienteNombre: string
  clienteNif: string | null
  fecha: string
  validezDias: number
  concepto: string
  baseImponible: number
  iva: number
  total: number
  estado: string
  notas: string | null
  createdAt: string
}

interface Formulario {
  numero: string
  clienteNombre: string
  clienteNif: string
  fecha: string
  validezDias: string
  concepto: string
  base: string
  iva: string
  notas: string
}

function hoyISO(): string {
  return new Date().toISOString().slice(0, 10)
}

const FORM_VACIO: Formulario = {
  numero: '',
  clienteNombre: '',
  clienteNif: '',
  fecha: hoyISO(),
  validezDias: '30',
  concepto: '',
  base: '',
  iva: '21',
  notas: '',
}

function formatMoney(cents: number): string {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100)
}

function parsearImporte(valor: string): number {
  const limpio = valor.trim().replace(/\s/g, '').replace(/[€]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')
  const num = parseFloat(limpio)
  return isNaN(num) ? NaN : num
}

function fechaValidez(fecha: string, dias: number): string {
  const d = new Date(fecha)
  if (isNaN(d.getTime())) return fecha
  d.setDate(d.getDate() + dias)
  return d.toISOString().slice(0, 10)
}

function colorEstado(estado: string): string {
  return COLOR_ESTADO[estado as EstadoProforma] ?? COLOR_ESTADO.borrador
}

export default function ProformasPage() {
  const [proformas, setProformas] = useState<Proforma[]>([])
  const [loading, setLoading] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [filtroEstado, setFiltroEstado] = useState<'todos' | EstadoProforma>('todos')

  const [dialogAbierto, setDialogAbierto] = useState(false)
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [form, setForm] = useState<Formulario>(FORM_VACIO)
  const [errorForm, setErrorForm] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [accionId, setAccionId] = useState<string | null>(null)

  const router = useRouter()
  const { perfilActivoId } = usePersonaActiva()
  const { t } = useLanguage()
  const getSupabase = useCallback(() => createClient(), [])

  const etiquetaEstado = (estado: EstadoProforma | string): string => {
    switch (estado) {
      case 'borrador': return t('facturaProforma.estadoBorrador')
      case 'enviada': return t('facturaProforma.estadoEnviada')
      case 'aceptada': return t('facturaProforma.estadoAceptada')
      case 'rechazada': return t('facturaProforma.estadoRechazada')
      default: return estado
    }
  }

  const fetchProformas = useCallback(async () => {
    setLoading(true)
    try {
      const { data: { user } } = await getSupabase().auth.getUser()
      if (!user) {
        setLoading(false)
        return
      }
      const perfilId = perfilActivoId ?? user.id
      const { data, error } = await getSupabase()
        .from('proformas')
        .select('*')
        .eq('perfilId', perfilId)
        .order('createdAt', { ascending: false })
        .limit(500)
      if (error) throw error
      setProformas((data ?? []) as Proforma[])
    } catch {
      toast.error(t('facturaProforma.errorNoCargar'))
    } finally {
      setLoading(false)
    }
  }, [getSupabase, perfilActivoId, t])

  useEffect(() => { fetchProformas() }, [fetchProformas])

  const abrirCrear = () => {
    setEditandoId(null)
    setForm({ ...FORM_VACIO, numero: `PF-${String(proformas.length + 1).padStart(3, '0')}` })
    setErrorForm(null)
    setDialogAbierto(true)
  }

  const abrirEditar = (p: Proforma) => {
    setEditandoId(p.id)
    setForm({
      numero: p.numero,
      clienteNombre: p.clienteNombre,
      clienteNif: p.clienteNif ?? '',
      fecha: p.fecha.slice(0, 10),
      validezDias: String(p.validezDias),
      concepto: p.concepto,
      base: (p.baseImponible / 100).toFixed(2).replace('.', ','),
      iva: String(p.iva),
      notas: p.notas ?? '',
    })
    setErrorForm(null)
    setDialogAbierto(true)
  }

  const validarFormulario = (): string | null => {
    if (!form.numero.trim()) return t('facturaProforma.errorNumeroObligatorio')
    if (!form.clienteNombre.trim()) return t('facturaProforma.errorClienteObligatorio')
    if (!form.concepto.trim()) return t('facturaProforma.errorConceptoObligatorio')
    if (!form.fecha) return t('facturaProforma.errorFechaObligatoria')
    const validez = parseInt(form.validezDias, 10)
    if (isNaN(validez) || validez < 1 || validez > 365) return t('facturaProforma.errorValidez')
    const base = parsearImporte(form.base)
    if (isNaN(base) || base <= 0) return t('facturaProforma.errorBase')
    const iva = parseFloat(form.iva.replace(',', '.'))
    if (isNaN(iva) || iva < 0 || iva > 100) return t('facturaProforma.errorIva')
    if (form.clienteNif.trim() && form.clienteNif.trim().length < 7) return t('facturaProforma.errorNif')
    return null
  }

  const guardar = async () => {
    const errorValidacion = validarFormulario()
    if (errorValidacion) {
      setErrorForm(errorValidacion)
      return
    }
    setErrorForm(null)
    setGuardando(true)
    try {
      const { data: { user } } = await getSupabase().auth.getUser()
      if (!user) throw new Error(t('facturaProforma.errorSesionGuardar'))

      const perfilId = perfilActivoId ?? user.id
      const baseCents = Math.round(parsearImporte(form.base) * 100)
      const ivaPct = Math.round(parseFloat(form.iva.replace(',', '.')))
      const total = baseCents + Math.round(baseCents * (ivaPct / 100))

      const payload = {
        numero: form.numero.trim(),
        clienteNombre: form.clienteNombre.trim(),
        clienteNif: form.clienteNif.trim() || null,
        fecha: form.fecha,
        validezDias: parseInt(form.validezDias, 10),
        concepto: form.concepto.trim(),
        baseImponible: baseCents,
        iva: ivaPct,
        total,
        notas: form.notas.trim() || null,
      }

      if (editandoId) {
        const { error } = await getSupabase().from('proformas').update(payload).eq('id', editandoId)
        if (error) throw error
        setProformas(prev => prev.map(p => (p.id === editandoId ? { ...p, ...payload } : p)))
        toast.success(t('facturaProforma.proformaActualizada'))
      } else {
        const nueva: Proforma = {
          id: crypto.randomUUID(),
          perfilId,
          estado: 'borrador',
          createdAt: new Date().toISOString(),
          ...payload,
        }
        const { error } = await getSupabase().from('proformas').insert(nueva)
        if (error) throw error
        setProformas(prev => [nueva, ...prev])
        toast.success(t('facturaProforma.proformaCreada'))
      }
      setDialogAbierto(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('facturaProforma.errorNoGuardar'))
    } finally {
      setGuardando(false)
    }
  }

  const eliminar = async (id: string) => {
    setAccionId(id)
    try {
      const { error } = await getSupabase().from('proformas').delete().eq('id', id)
      if (error) throw error
      setProformas(prev => prev.filter(p => p.id !== id))
      toast.success(t('facturaProforma.eliminada'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('facturaProforma.errorNoEliminar'))
    } finally {
      setAccionId(null)
    }
  }

  const cambiarEstado = async (id: string, nuevoEstado: EstadoProforma) => {
    setAccionId(id)
    try {
      const { error } = await getSupabase().from('proformas').update({ estado: nuevoEstado }).eq('id', id)
      if (error) throw error
      setProformas(prev => prev.map(p => (p.id === id ? { ...p, estado: nuevoEstado } : p)))
      toast.success(t('facturaProforma.proformaMarcada').replace('{estado}', etiquetaEstado(nuevoEstado)))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('facturaProforma.errorNoCambiarEstado'))
    } finally {
      setAccionId(null)
    }
  }

  const convertirAFactura = async (p: Proforma) => {
    setAccionId(p.id)
    try {
      const { data: { user } } = await getSupabase().auth.getUser()
      if (!user) throw new Error(t('facturaProforma.errorSesionConvertir'))

      const nuevaFacturaId = crypto.randomUUID()
      const { error: insertError } = await getSupabase().from('facturas').insert({
        id: nuevaFacturaId,
        perfilId: p.perfilId,
        numero: p.numero,
        tipo: 'ingreso',
        emisorReceptor: p.clienteNombre,
        nifContraparte: p.clienteNif,
        fechaEmision: p.fecha,
        fechaVencimiento: fechaValidez(p.fecha, p.validezDias),
        baseImponible: p.baseImponible,
        iva: p.iva,
        total: p.total,
        estado: 'pendiente',
        notas: p.notas ? `${p.concepto} — ${p.notas}` : p.concepto,
        moneda: 'EUR',
        tipoCambio: 1,
        descuentoPorcentaje: 0,
        createdAt: new Date().toISOString(),
      })
      if (insertError) throw insertError

      const { error: updateError } = await getSupabase().from('proformas').update({ estado: 'aceptada' }).eq('id', p.id)
      if (updateError) throw updateError

      setProformas(prev => prev.map(x => (x.id === p.id ? { ...x, estado: 'aceptada' } : x)))
      toast.success(t('facturaProforma.proformaConvertida'), {
        description: t('facturaProforma.facturaCreadaDesc').replace('{numero}', p.numero),
        action: {
          label: t('facturaProforma.verFactura'),
          onClick: () => router.push(`/gestoria/facturas/${nuevaFacturaId}`),
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('facturaProforma.errorNoConvertir'))
    } finally {
      setAccionId(null)
    }
  }

  const visibles = useMemo(() => {
    let result = proformas
    if (filtroEstado !== 'todos') result = result.filter(p => p.estado === filtroEstado)
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase()
      result = result.filter(
        p => p.clienteNombre.toLowerCase().includes(q) || p.numero.toLowerCase().includes(q)
      )
    }
    return result
  }, [proformas, filtroEstado, busqueda])

  const totalPreview = useMemo(() => {
    const base = parsearImporte(form.base)
    if (isNaN(base)) return null
    const iva = parseFloat(form.iva.replace(',', '.'))
    if (isNaN(iva)) return null
    const baseCents = Math.round(base * 100)
    return baseCents + Math.round(baseCents * (iva / 100))
  }, [form.base, form.iva])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-heading font-bold tracking-tight">{t('facturaProforma.titulo')}</h1>
          <p className="text-muted-foreground">{t('facturaProforma.subtituloCrear')}</p>
        </div>
        <Button onClick={abrirCrear}>
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          {t('facturaProforma.nuevaProforma')}
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder={t('facturaProforma.buscarClienteNumero')}
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            className="pl-9"
            aria-label={t('facturaProforma.buscarProformas')}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(['todos', ...ESTADOS_PROFORMA] as const).map(e => (
            <Button
              key={e}
              variant={filtroEstado === e ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setFiltroEstado(e)}
            >
              {e === 'todos' ? t('facturaProforma.todos') : etiquetaEstado(e)}
            </Button>
          ))}
        </div>
      </div>

      {loading ? (
        <Card>
          <CardContent className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t('facturaProforma.cargando')}
          </CardContent>
        </Card>
      ) : visibles.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12">
            <FileText className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
            <div className="text-center">
              <p className="font-medium">
                {busqueda || filtroEstado !== 'todos' ? t('facturaProforma.noHayResultados') : t('facturaProforma.todaviaNoHayProformas')}
              </p>
              <p className="text-sm text-muted-foreground">
                {busqueda || filtroEstado !== 'todos'
                  ? t('facturaProforma.pruebaOtrosFiltros')
                  : t('facturaProforma.creaPrimeraConBoton')}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-4 py-3 text-left font-medium">{t('facturaProforma.numeroEtiqueta')}</th>
                <th className="px-4 py-3 text-left font-medium">{t('facturaProforma.cliente')}</th>
                <th className="px-4 py-3 text-left font-medium">{t('facturaProforma.concepto')}</th>
                <th className="px-4 py-3 text-left font-medium">{t('facturaProforma.fecha')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('facturaProforma.total')}</th>
                <th className="px-4 py-3 text-center font-medium">{t('facturaProforma.estado')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('common.acciones')}</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map(p => (
                <tr key={p.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">{p.numero}</td>
                  <td className="px-4 py-3">
                    <div>{p.clienteNombre}</div>
                    {p.clienteNif && <div className="text-xs text-muted-foreground">{p.clienteNif}</div>}
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 text-muted-foreground">{p.concepto}</td>
                  <td className="px-4 py-3">
                    <div>{new Date(p.fecha).toLocaleDateString('es-ES')}</div>
                    <div className="text-xs text-muted-foreground">{t('facturaProforma.validaDias').replace('{dias}', String(p.validezDias))}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-medium">{formatMoney(p.total)}</td>
                  <td className="px-4 py-3 text-center">
                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${colorEstado(p.estado)}`}>
                      {etiquetaEstado(p.estado)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {p.estado !== 'aceptada' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void convertirAFactura(p)}
                          disabled={accionId === p.id}
                          title={t('facturaProforma.convertirAFactura')}
                        >
                          {accionId === p.id ? (
                            <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <ArrowRight className="mr-1 h-3 w-3" aria-hidden="true" />
                          )}
                          {t('facturaProforma.convertirAFactura')}
                        </Button>
                      )}
                      <select
                        value={ESTADOS_PROFORMA.includes(p.estado as EstadoProforma) ? p.estado : 'borrador'}
                        onChange={e => void cambiarEstado(p.id, e.target.value as EstadoProforma)}
                        disabled={accionId === p.id}
                        aria-label={t('facturaProforma.cambiarEstadoDe').replace('{numero}', p.numero)}
                        className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {ESTADOS_PROFORMA.map(e => (
                          <option key={e} value={e} className="bg-background text-foreground">
                            {etiquetaEstado(e)}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title={t('facturaProforma.editarProforma')}
                        onClick={() => abrirEditar(p)}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive"
                            aria-label={`${t('facturaProforma.eliminarProforma')} ${p.numero}`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{t('facturaProforma.eliminarTitle')}</AlertDialogTitle>
                            <AlertDialogDescription>
                              {t('facturaProforma.eliminarDescDatos')
                                .replace('{numero}', p.numero)
                                .replace('{cliente}', p.clienteNombre)}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{t('facturaProforma.cancelar')}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => void eliminar(p.id)}>{t('facturaProforma.eliminar')}</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={dialogAbierto} onOpenChange={setDialogAbierto}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editandoId ? t('facturaProforma.editarProforma') : t('facturaProforma.nuevaProforma')}</DialogTitle>
            <DialogDescription>
              {t('facturaProforma.dialogoDescripcion')}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="proforma-numero">{t('facturaProforma.numeroEtiqueta')}</Label>
              <Input id="proforma-numero" value={form.numero} onChange={e => setForm(f => ({ ...f, numero: e.target.value }))} placeholder="PF-001" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="proforma-fecha">{t('facturaProforma.fecha')}</Label>
              <Input id="proforma-fecha" type="date" value={form.fecha} onChange={e => setForm(f => ({ ...f, fecha: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="proforma-cliente">{t('facturaProforma.clienteObligatorio')}</Label>
              <Input id="proforma-cliente" value={form.clienteNombre} onChange={e => setForm(f => ({ ...f, clienteNombre: e.target.value }))} placeholder={t('facturaProforma.placeholderCliente')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="proforma-nif">{t('facturaProforma.nifCliente')}</Label>
              <Input id="proforma-nif" value={form.clienteNif} onChange={e => setForm(f => ({ ...f, clienteNif: e.target.value }))} placeholder="B-12345678" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="proforma-validez">{t('facturaProforma.validezDias')}</Label>
              <Input id="proforma-validez" type="number" min={1} max={365} value={form.validezDias} onChange={e => setForm(f => ({ ...f, validezDias: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="proforma-iva">{t('facturaProforma.ivaPorcentaje')}</Label>
              <select
                id="proforma-iva"
                value={form.iva}
                onChange={e => setForm(f => ({ ...f, iva: e.target.value }))}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="21">21 %</option>
                <option value="10">10 %</option>
                <option value="4">4 %</option>
                <option value="0">0 %</option>
              </select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="proforma-concepto">{t('facturaProforma.conceptoObligatorio')}</Label>
              <Input id="proforma-concepto" value={form.concepto} onChange={e => setForm(f => ({ ...f, concepto: e.target.value }))} placeholder={t('facturaProforma.placeholderConcepto')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="proforma-base">{t('facturaProforma.baseImponible')}</Label>
              <Input id="proforma-base" inputMode="decimal" value={form.base} onChange={e => setForm(f => ({ ...f, base: e.target.value }))} placeholder="1000,00" />
            </div>
            <div className="flex flex-col justify-end">
              <span className="text-xs text-muted-foreground">{t('facturaProforma.totalCalculado')}</span>
              <span className="text-lg font-semibold">
                {totalPreview !== null ? formatMoney(totalPreview) : '—'}
              </span>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="proforma-notas">{t('facturaProforma.notas')}</Label>
              <Textarea id="proforma-notas" rows={3} value={form.notas} onChange={e => setForm(f => ({ ...f, notas: e.target.value }))} placeholder={t('facturaProforma.placeholderNotas')} />
            </div>
          </div>

          {errorForm && <p className="text-sm text-destructive">{errorForm}</p>}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogAbierto(false)} disabled={guardando}>
              {t('facturaProforma.cancelar')}
            </Button>
            <Button onClick={() => void guardar()} disabled={guardando}>
              {guardando ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  {t('common.guardando')}
                </>
              ) : editandoId ? (
                t('facturaProforma.guardarCambios')
              ) : (
                t('facturaProforma.crearProforma')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Toaster richColors position="top-right" />
    </div>
  )
}
