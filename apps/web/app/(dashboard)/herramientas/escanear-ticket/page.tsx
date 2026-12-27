'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { usePersonaActiva } from '@/contexts/persona-activa-context'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Camera, Upload, CheckCircle, RotateCcw, Loader2, FileText, Euro, Calendar, Tag, Zap } from 'lucide-react'
import { montarDatosTicket, type TicketData } from '@/lib/ticket-data'
import { useLanguage } from '@/contexts/language-context'

/** Clave local del botón "opencode #1" (IA de pago la primera) */
const CLAVE_PAGA_PRIMERO = 'mantigestor_opencode_primero'

function formatEuro(v: number): string {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(v)
}

async function extraerDatosOCR(imagenBase64: string, pagaPrimero = false): Promise<{ datos: TicketData; aviso: string; fuente: 'ocr' | 'ia' }> {
  const res = await fetch('/api/ocr-image', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // "opencode #1": el servidor revalida que el correo tenga permiso
      ...(pagaPrimero ? { 'x-ia-paga-primero': '1' } : {}),
    },
    body: JSON.stringify({ image: imagenBase64 }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    // Sin mensaje del servidor: el componente pinta el texto traducido
    throw new Error(err.error || '')
  }
  const data = await res.json()
  const { datos, aviso, fuente } = montarDatosTicket(data)
  return { datos, aviso, fuente }
}

export default function EscanearTicketPage() {
  const router = useRouter()
  const { t } = useLanguage()
  const { perfilActivoId } = usePersonaActiva()
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [modo, setModo] = useState<'idle' | 'camera' | 'capturing' | 'preview' | 'result'>('idle')
  const [datos, setDatos] = useState<TicketData | null>(null)
  const [imagenCapturada, setImagenCapturada] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [fuente, setFuente] = useState<'ocr' | 'ia'>('ocr')
  const [pagaPrimeroDisponible, setPagaPrimeroDisponible] = useState(false)
  const [pagaPrimeroActivo, setPagaPrimeroActivo] = useState(false)
  const [fotoGuardada, setFotoGuardada] = useState(false)

  useEffect(() => {
    try {
      setPagaPrimeroActivo(localStorage.getItem(CLAVE_PAGA_PRIMERO) === '1')
    } catch { /* sin localStorage */ }
    // El servidor decide si este usuario puede ver el botón (los correos
    // autorizados viven en env, nunca llegan al navegador)
    let cancelado = false
    fetch('/api/ia/estado')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { pagaPrimeroDisponible?: boolean } | null) => {
        if (!cancelado && d?.pagaPrimeroDisponible) setPagaPrimeroDisponible(true)
      })
      .catch(() => undefined)
    return () => { cancelado = true }
  }, [])

  const alternarPagaPrimero = useCallback(() => {
    setPagaPrimeroActivo(prev => {
      const nuevo = !prev
      try {
        localStorage.setItem(CLAVE_PAGA_PRIMERO, nuevo ? '1' : '0')
      } catch { /* sin localStorage */ }
      return nuevo
    })
  }, [])
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState(false)

  const iniciarCamara = useCallback(async () => {
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
      })
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      setModo('camera')
    } catch {
      setError(t('escanearTicket.errorCamara'))
    }
  }, [t])

  const capturarFoto = useCallback(async () => {
    if (!videoRef.current || !canvasRef.current) return
    setModo('capturing')

    const video = videoRef.current
    const canvas = canvasRef.current
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.drawImage(video, 0, 0)
    const imagenBase64 = canvas.toDataURL('image/jpeg', 0.8)
    setImagenCapturada(imagenBase64)

    // Stop camera
    const stream = video.srcObject as MediaStream
    stream?.getTracks().forEach(t => t.stop())

    try {
      const { datos, aviso, fuente } = await extraerDatosOCR(imagenBase64, pagaPrimeroActivo)
      setDatos(datos)
      setAviso(aviso)
      setFuente(fuente)
      setModo('preview')
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('escanearTicket.errorProcesar'))
      setModo('camera')
    }
  }, [pagaPrimeroActivo, t])

  const handleFileUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setError(t('escanearTicket.errorTamano'))
      e.target.value = ''
      return
    }
    if (file.type && !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setError(t('escanearTicket.errorFormato'))
      e.target.value = ''
      return
    }

    setError(null)
    setModo('capturing')

    const reader = new FileReader()
    reader.onload = async (ev) => {
      const imagenBase64 = ev.target?.result as string
      setImagenCapturada(imagenBase64)

      try {
        const { datos, aviso, fuente } = await extraerDatosOCR(imagenBase64, pagaPrimeroActivo)
        setDatos(datos)
        setAviso(aviso)
        setFuente(fuente)
        setModo('preview')
      } catch (e) {
        setError(e instanceof Error && e.message ? e.message : t('escanearTicket.errorProcesar'))
        setModo('idle')
      }
    }
    reader.readAsDataURL(file)
  }, [pagaPrimeroActivo, t])

  const guardarFactura = async () => {
    if (!datos) return
    setGuardando(true)
    setError(null)

    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error(t('escanearTicket.sinSesion'))

      const baseImponible = Math.round(datos.baseImponible * 100)
      const total = Math.round(datos.total * 100)
      const numeroTicket = `TICKET-${Date.now()}`
      const { error: insertError } = await supabase.from('facturas').insert({
        id: crypto.randomUUID(),
        perfilId: perfilActivoId ?? user.id,
        numero: numeroTicket,
        tipo: 'gasto',
        emisorReceptor: datos.proveedor || datos.concepto,
        nifContraparte: '',
        fechaEmision: datos.fecha,
        fechaVencimiento: null,
        baseImponible,
        iva: datos.ivaPorcentaje,
        total,
        estado: 'pendiente',
        categoriaGasto: 'otros',
        notas: datos.concepto,
        moneda: 'EUR',
        tipoCambio: 1,
        descuentoPorcentaje: datos.descuentoPorcentaje,
      })
      if (insertError) throw new Error(insertError.message)

      // Guardar también la FOTO en Documentos (bucket privado de Storage).
      // Best-effort: si falla, la factura ya está guardada y se avisa abajo.
      setFotoGuardada(false)
      if (imagenCapturada) {
        try {
          const perfil = perfilActivoId ?? user.id
          const nombreFichero = `${crypto.randomUUID()}.jpg`
          const ruta = `${perfil}/${nombreFichero}`
          const blob = await (await fetch(imagenCapturada)).blob()
          const { error: uploadError } = await supabase.storage
            .from('documentos')
            .upload(ruta, blob, { contentType: 'image/jpeg' })
          if (uploadError) throw new Error(uploadError.message)

          const { data: urlData } = supabase.storage.from('documentos').getPublicUrl(ruta)
          const { error: docError } = await supabase.from('documentos').insert({
            id: crypto.randomUUID(),
            perfilId: perfil,
            tipo: 'factura',
            nombre: `${numeroTicket}${datos.proveedor ? ` ${datos.proveedor.slice(0, 40)}` : ''}.jpg`,
            tamanoBytes: blob.size,
            url: urlData.publicUrl,
          })
          if (docError) throw new Error(docError.message)
          setFotoGuardada(true)
        } catch (e) {
          // No bloqueamos el guardado de la factura por un fallo de la foto
          console.error('No se pudo guardar la foto del ticket:', e instanceof Error ? e.message : e)
        }
      }

      setGuardado(true)
      setModo('result')
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('escanearTicket.errorGuardar'))
    } finally {
      setGuardando(false)
    }
  }

  const reiniciar = () => {
    setModo('idle')
    setDatos(null)
    setImagenCapturada(null)
    setError(null)
    setAviso(null)
    setFuente('ocr')
    setGuardado(false)
    setGuardando(false)
    setFotoGuardada(false)
  }

  const actualizarCampo = (campo: keyof TicketData, valor: string | number) => {
    if (!datos) return
    const nuevos = { ...datos, [campo]: valor }

    // Recalcular IVA si cambia base o porcentaje
    if (campo === 'baseImponible' || campo === 'ivaPorcentaje') {
      const base = campo === 'baseImponible' ? Number(valor) : datos.baseImponible
      const porcentaje = campo === 'ivaPorcentaje' ? Number(valor) : datos.ivaPorcentaje
      nuevos.iva = Math.round(base * (porcentaje / 100) * 100) / 100
      nuevos.total = Math.round((base + nuevos.iva) * 100) / 100
    }
    if (campo === 'total' && datos.ivaPorcentaje > 0) {
      const total = Number(valor)
      nuevos.baseImponible = Math.round((total / (1 + datos.ivaPorcentaje / 100)) * 100) / 100
      nuevos.iva = Math.round((total - nuevos.baseImponible) * 100) / 100
    }

    setDatos(nuevos)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t('escanearTicket.titulo')}</h1>
        <p className="text-muted-foreground">
          {t('escanearTicket.subtitulo')}
        </p>
      </div>

      {pagaPrimeroDisponible && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
          <Button
            variant={pagaPrimeroActivo ? 'default' : 'outline'}
            size="sm"
            onClick={alternarPagaPrimero}
            aria-pressed={pagaPrimeroActivo}
            title={t('escanearTicket.pagaPrimeroTitulo')}
          >
            <Zap className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            opencode #1
          </Button>
          <span className="text-xs text-muted-foreground">
            {pagaPrimeroActivo
              ? t('escanearTicket.pagaPrimeroActivo')
              : t('escanearTicket.pagaPrimeroInactivo')}
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm dark:bg-red-950 dark:border-red-800">
          <p className="text-red-700 dark:text-red-300">{error}</p>
        </div>
      )}

      {/* Idle state: choose input method */}
      {modo === 'idle' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Camera className="h-5 w-5" />
              {t('escanearTicket.metodoCaptura')}
            </CardTitle>
            <CardDescription>
              {t('escanearTicket.metodoCapturaDesc')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button onClick={iniciarCamara} className="w-full" size="lg">
              <Camera className="mr-2 h-5 w-5" />
              {t('escanearTicket.abrirCamara')}
            </Button>
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground">{t('escanearTicket.o')}</span>
              </div>
            </div>
            <div>
              <label htmlFor="file-upload">
                <Button variant="outline" className="w-full" size="lg" asChild>
                  <span>
                    <Upload className="mr-2 h-5 w-5" />
                    {t('escanearTicket.subirImagen')}
                  </span>
                </Button>
              </label>
              <input
                id="file-upload"
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handleFileUpload}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Camera mode */}
      {(modo === 'camera' || modo === 'capturing') && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Camera className="h-5 w-5" />
              {t('escanearTicket.camaraActiva')}
            </CardTitle>
            <CardDescription>
              {t('escanearTicket.encuadraTicket')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative rounded-lg overflow-hidden bg-black">
              <video
                ref={videoRef}
                className="w-full max-h-[400px] object-contain"
                playsInline
                muted
              />
              <div className="absolute inset-0 border-2 border-dashed border-white/30 rounded-lg pointer-events-none" />
            </div>
            <canvas ref={canvasRef} className="hidden" />
            <div className="flex gap-2">
              <Button
                onClick={capturarFoto}
                disabled={modo === 'capturing'}
                className="flex-1"
              >
                {modo === 'capturing' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Camera className="mr-2 h-4 w-4" />
                )}
                {modo === 'capturing' ? t('escanearTicket.procesando') : t('escanearTicket.capturar')}
              </Button>
              <Button variant="outline" onClick={() => {
                const stream = videoRef.current?.srcObject as MediaStream
                stream?.getTracks().forEach(pista => pista.stop())
                reiniciar()
              }}>
                {t('common.cancelar')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Preview with editable data */}
      {modo === 'preview' && datos && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              {t('escanearTicket.datosExtraidos')}
            </CardTitle>
            <CardDescription>
              {t('escanearTicket.revisaDatos')}
              {fuente === 'ia' && (
                <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                  {t('escanearTicket.lecturaIA')}
                </span>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {imagenCapturada && (
              <div className="rounded-lg overflow-hidden border">
                {/* eslint-disable-next-line @next/next/no-img-element -- preview de contenido de usuario (data:/blob) sin dimensiones fijas */}
                <img
                  src={imagenCapturada}
                  alt={t('escanearTicket.altTicket')}
                  className="w-full max-h-[200px] object-contain"
                />
              </div>
            )}

            {aviso && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                {aviso}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" /> {t('common.fecha')}
                </Label>
                <Input
                  type="date"
                  value={datos.fecha}
                  onChange={e => actualizarCampo('fecha', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5" /> {t('escanearTicket.proveedor')}
                </Label>
                <Input
                  value={datos.proveedor}
                  onChange={e => actualizarCampo('proveedor', e.target.value)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>{t('escanearTicket.concepto')}</Label>
                <Input
                  value={datos.concepto}
                  onChange={e => actualizarCampo('concepto', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">
                  <Euro className="h-3.5 w-3.5" /> {t('escanearTicket.baseImponible')}
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={datos.baseImponible}
                  onChange={e => actualizarCampo('baseImponible', parseFloat(e.target.value) || 0)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t('escanearTicket.ivaPorcentaje')}</Label>
                <select
                  value={datos.ivaPorcentaje}
                  onChange={e => actualizarCampo('ivaPorcentaje', parseInt(e.target.value))}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  {!([21, 10, 4, 0] as number[]).includes(datos.ivaPorcentaje) && (
                    // tipo mixto (tabla de IVA con varios tipos): se muestra el efectivo
                    <option value={datos.ivaPorcentaje}>{datos.ivaPorcentaje}%</option>
                  )}
                  <option value={21}>21%</option>
                  <option value={10}>10%</option>
                  <option value={4}>4%</option>
                  <option value={0}>0%</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label>{t('escanearTicket.ivaImporte')}</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={datos.iva}
                  readOnly
                  className="bg-muted"
                />
              </div>
              <div className="space-y-2">
                <Label className="font-bold">{t('common.total')}</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={datos.total}
                  onChange={e => actualizarCampo('total', parseFloat(e.target.value) || 0)}
                  className="font-bold"
                />
              </div>
            </div>

            <div className="rounded-lg bg-muted/30 p-3 text-sm">
              <p className="font-medium">{t('escanearTicket.resumen')}</p>
              <p className="text-muted-foreground">
                {t('escanearTicket.resumenLinea')
                  .replace('{importeIva}', formatEuro(datos.iva))
                  .replace('{proveedor}', datos.proveedor)
                  .replace('{fecha}', datos.fecha)
                  .replace('{base}', formatEuro(datos.baseImponible))
                  .replace('{iva}', String(datos.ivaPorcentaje))}{' '}
                <strong>{formatEuro(datos.total)}</strong>
              </p>
              {datos.precioTotal !== null && datos.descuentoPorcentaje > 0 && (
                <p className="text-amber-700 dark:text-amber-300">
                  {t('escanearTicket.descuentoLinea')
                    .replace('{precioTotal}', formatEuro(datos.precioTotal))
                    .replace('{descuento}', String(datos.descuentoPorcentaje))}{' '}
                  <strong>{formatEuro(datos.total)}</strong>
                </p>
              )}
            </div>

            {datos.lineas.length > 0 && (
              <div className="rounded-lg border p-3">
                <p className="mb-2 text-sm font-medium">{t('escanearTicket.desgloseTitulo')}</p>
                <ul className="space-y-1">
                  {datos.lineas.map((linea, i) => (
                    <li key={`${linea.descripcion}-${i}`} className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-muted-foreground">
                        {linea.cantidad !== null && linea.cantidad !== 1 ? `${linea.cantidad} × ` : ''}
                        {linea.descripcion}
                      </span>
                      {linea.importe !== null && (
                        <span className="shrink-0 font-medium">{formatEuro(linea.importe)}</span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t('escanearTicket.desgloseAviso')}
                </p>
              </div>
            )}

            <div className="flex gap-2">
              <Button
                onClick={guardarFactura}
                disabled={guardando || !datos.concepto}
                className="flex-1"
              >
                {guardando ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle className="mr-2 h-4 w-4" />
                )}
                {guardando ? t('common.guardando') : t('escanearTicket.guardarFactura')}
              </Button>
              <Button variant="outline" onClick={reiniciar}>
                <RotateCcw className="mr-2 h-4 w-4" />
                {t('common.cancelar')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Result */}
      {modo === 'result' && guardado && datos && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="rounded-full bg-green-100 p-3 dark:bg-green-900">
                <CheckCircle className="h-8 w-8 text-green-600" />
              </div>
              <div>
                <h3 className="text-lg font-bold">{t('escanearTicket.facturaGuardada')}</h3>
                <p className="text-muted-foreground">
                  {datos.proveedor} · {formatEuro(datos.total)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {fotoGuardada
                    ? t('escanearTicket.fotoGuardada')
                    : t('escanearTicket.sinFoto')}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1 h-7 px-2 text-xs"
                  onClick={() => router.push('/gestoria/documentos')}
                >
                  {t('escanearTicket.verDocumentos')}
                </Button>
              </div>
              <div className="flex gap-2">
                <Button onClick={reiniciar}>
                  <Camera className="mr-2 h-4 w-4" />
                  {t('escanearTicket.escanearOtro')}
                </Button>
                <Button variant="outline" onClick={() => router.push('/gestoria/facturas')}>
                  <FileText className="mr-2 h-4 w-4" />
                  {t('escanearTicket.verFacturas')}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
