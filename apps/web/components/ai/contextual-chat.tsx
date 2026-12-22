'use client'

import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { MessageCircle, Send, X, Minimize2, Sparkles, Loader2, Paperclip, ThumbsUp, ThumbsDown, Check, Download, Mic, Sun, Moon } from 'lucide-react'
import { useTheme } from 'next-themes'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLanguage } from '@/contexts/language-context'
import { TextoConRutas } from '@/components/ai/texto-con-rutas'
import { nombreProveedor, detectarContexto, CLAVE_CONTEXTO, chipsParaRuta } from '@/lib/guia-app'
import { enviarChat, enviarFeedback, borrarHistorialChat, type AccionPendiente } from '@/lib/ai-chat-client'
import { reportarErrorCliente } from '@/lib/errores'
import { escucharPreguntas } from '@/lib/chat-eventos'
import { cn } from '@/lib/utils'
import { descargarCsv } from '@/lib/descargar-csv'
import { useSpeechRecognition, IDIOMAS_VOZ } from '@/hooks/use-speech-recognition'

interface Mensaje {
  role: 'user' | 'assistant'
  content: string
  /** Slot que respondió (badge "OpenCode Go", "Cloudflare"…) */
  proveedor?: string | null
  /** La respuesta se cortó por límite de tokens */
  truncado?: boolean
  /** Se cortó la conexión a mitad de stream */
  parcial?: boolean
  /** Foto adjunta (data URL) para mostrarla en el burbuja del usuario */
  imagen?: string
  /** Acción de escritura pendiente de "Ejecutar" (marcar pagada, recordatorio…) */
  accion?: AccionPendiente
  /** Preguntas de seguimiento propuestas al final de la respuesta */
  sugerencias?: string[]
  /** id de la fila en chat_historial (para el 👍/👎, #18) */
  mensajeId?: string
  /** Valoración dada por el usuario a esta respuesta */
  feedback?: 'util' | 'no_util'
  /** CSV preparado por el asistente (#n) para descargarlo */
  descarga?: { nombre: string; filas: string[][] }
}

/** Mismos formatos y límite que el servidor (jpeg/png/webp/gif,5 MB) */
const TIPOS_IMAGEN_CHAT = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const TAMANO_IMAGEN_CHAT = 5 * 1024 * 1024

interface VencimientoFactura {
  id: string
  numero: string
  tipo: string
  emisorReceptor: string
  total: number // céntimos
  fechaVencimiento: string
}

const formatEuros = (centimos: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(centimos / 100)

const STORAGE_KEY = 'mantigestor_chat_historial'
/** Clave local del botón "opencode #1" (IA de pago la primera) */
const CLAVE_PAGA_PRIMERO = 'mantigestor_opencode_primero'

export function ContextualChat() {
  const pathname = usePathname()
  const { t, idioma } = useLanguage()
  const { setTheme, resolvedTheme } = useTheme()
  const contexto = useMemo(() => detectarContexto(pathname), [pathname])
  const [abierto, setAbierto] = useState(false)
  const [minimizado, setMinimizado] = useState(false)
  const [mensajes, setMensajes] = useState<Mensaje[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [auth, setAuth] = useState(false)
  const [pagaPrimeroDisponible, setPagaPrimeroDisponible] = useState(false)
  const [pagaPrimeroActivo, setPagaPrimeroActivo] = useState(false)
  const [imagen, setImagen] = useState<string | null>(null)
  const [errorImagen, setErrorImagen] = useState<string | null>(null)
  const [borrarPendiente, setBorrarPendiente] = useState(false)
  const [borrando, setBorrando] = useState(false)
  /** Pregunta que llegó desde la búsqueda global (#z2) */
  const [pendientePregunta, setPendientePregunta] = useState<string | null>(null)
  /** Aviso proactivo de vencimientos (#j) */
  const [vencimientos, setVencimientos] = useState<VencimientoFactura[]>([])
  const [avisoDescartado, setAvisoDescartado] = useState(false)
  /** Dictado por voz (#m): Web Speech API en el idioma de la interfaz */
  const speech = useSpeechRecognition({ lang: IDIOMAS_VOZ[idioma] ?? 'es-ES' })
  const dictadoActivoRef = useRef(false)
  const inputFileRef = useRef<HTMLInputElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const getSupabase = useCallback(() => createClient(), [])

  useEffect(() => {
    getSupabase().auth.getUser().then(({ data: { user } }) => setAuth(!!user))
  }, [getSupabase])

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) setMensajes(JSON.parse(raw))
    } catch { /* ignore */ }
  }, [])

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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [mensajes])

  // #z2: la búsqueda global (Ctrl+K) puede abrir el chat y preguntar
  useEffect(() => escucharPreguntas(texto => {
    setAbierto(true)
    setMinimizado(false)
    setPendientePregunta(texto)
  }), [])

  // Dictado (#m): mientras se escucha, el texto va al input; al parar se
  // queda el definitivo (si el usuario escribe a mano, no se le toca)
  useEffect(() => {
    if (speech.escuchando) {
      dictadoActivoRef.current = true
      setInput(speech.transcripcion + speech.transcripcionInterina)
    } else if (dictadoActivoRef.current) {
      dictadoActivoRef.current = false
      if (speech.transcripcion) setInput(speech.transcripcion)
    }
  }, [speech.escuchando, speech.transcripcion, speech.transcripcionInterina])

  // Aviso proactivo (#j): próximos vencimientos al abrir el chat
  useEffect(() => {
    if (!abierto || !auth || avisoDescartado) return
    let cancelado = false
    fetch('/api/facturas/vencimientos')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { data?: VencimientoFactura[] } | null) => {
        if (!cancelado && Array.isArray(d?.data) && d.data.length > 0) setVencimientos(d.data)
      })
      .catch(() => undefined)
    return () => { cancelado = true }
  }, [abierto, auth, avisoDescartado])

  useEffect(() => {
    // Debounce: durante el streaming se emiten tokens a decenas por segundo
    const guardado = setTimeout(() => {
      if (mensajes.length === 0) return
      // Las fotos y los CSV no se guardan en localStorage (pesan MB y no
      // caben en la cuota): la foto se recupera del servidor, el CSV no)
      const paraGuardar = mensajes.slice(-50).map(m =>
        m.imagen || m.descarga ? { ...m, imagen: undefined, descarga: undefined } : m
      )
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(paraGuardar))
      } catch { /* cuota superada: se ignora */ }
    }, 400)
    return () => clearTimeout(guardado)
  }, [mensajes])

  /** Valida y lee una foto del usuario como data URL (mismo criterio que el servidor) */
  const adjuntarImagen = useCallback((file?: File | null) => {
    if (!file) return
    if (!TIPOS_IMAGEN_CHAT.includes(file.type)) {
      setErrorImagen(t('ai.errorImagen'))
      return
    }
    if (file.size > TAMANO_IMAGEN_CHAT) {
      setErrorImagen(t('ai.errorImagenTamano'))
      return
    }
    setErrorImagen(null)
    const lector = new FileReader()
    lector.onload = () => setImagen(String(lector.result))
    lector.onerror = () => setErrorImagen(t('ai.errorImagen'))
    lector.readAsDataURL(file)
  }, [t])

  const handleSend = useCallback(async (msg?: string, confirmar?: AccionPendiente) => {
    const texto = (msg ?? input).trim()
    if (loading) return
    if (!confirmar && !texto && !imagen) return
    const fotoAdjunta = confirmar ? null : imagen
    const contenido = texto || t('ai.describeFoto')
    setInput('')
    setImagen(null)
    setErrorImagen(null)
    setMensajes(prev => [...prev, {
      role: 'user',
      content: texto || t('ai.fotoAdjunta'),
      ...(fotoAdjunta ? { imagen: fotoAdjunta } : {}),
    }])
    // Hueco de la respuesta que se irá rellenando token a token
    setMensajes(prev => [...prev, { role: 'assistant', content: '' }])
    setLoading(true)

    const actualizarUltimo = (cambio: (m: Mensaje) => Mensaje) => {
      setMensajes(prev => {
        const copia = prev.slice()
        const i = copia.length - 1
        if (copia[i]?.role === 'assistant') copia[i] = cambio(copia[i]!)
        return copia
      })
    }

    try {
      const r = await enviarChat({
        mensaje: contenido,
        // Solo rol+texto: sin fotos ni metadatos (el servidor solo pide eso)
        historial: mensajes.slice(-6).map(m => ({ role: m.role, content: m.content })),
        contexto: contexto,
        // Para que el asistente sepa en qué pantalla estás y en tu idioma
        ruta: pathname,
        idioma,
        ...(fotoAdjunta ? { imagen: fotoAdjunta } : {}),
        pagaPrimero: pagaPrimeroActivo,
        // Acción confirmada por el usuario → el servidor la ejecuta
        ...(confirmar
          ? { confirmarAccion: { herramienta: confirmar.herramienta, argumentos: confirmar.argumentos } }
          : {}),
      }, token => actualizarUltimo(m => ({ ...m, content: m.content + token })))

      actualizarUltimo(() => ({
        role: 'assistant',
        content: r.respuesta,
        proveedor: r.proveedor,
        truncado: r.truncado,
        parcial: r.parcial,
        // El asistente pide ejecutar una acción → botones de confirmación
        ...(r.requiereConfirmacion && r.accion ? { accion: r.accion } : {}),
        // Preguntas de seguimiento propuestas (#12)
        ...(r.sugerencias && r.sugerencias.length > 0 ? { sugerencias: r.sugerencias } : {}),
        // id de la fila para poder valorar la respuesta (#18)
        ...(r.mensajeId ? { mensajeId: r.mensajeId } : {}),
        // CSV listo para descargar (#n)
        ...(r.descarga ? { descarga: r.descarga } : {}),
      }))
    } catch (e) {
      // #z1: solo los fallos de infraestructura van al panel de errores
      // (los avisos de negocio —Plan Pro, límite mensual— no lo son)
      if (e instanceof Error && (e.message === 'Error de conexión' || e.message.startsWith('La respuesta se cortó'))) {
        reportarErrorCliente(pathname, e)
      }
      // Se retira el hueco vacío y se explica el error (si el servidor manda
      // uno concreto —límite mensual, rate limit— se muestra tal cual)
      const detalle = e instanceof Error && e.message && e.message !== 'Error de conexión'
        ? e.message
        : t('ai.errorProcesando')
      setMensajes(prev => {
        const copia = prev.slice()
        const ultimo = copia[copia.length - 1]
        if (ultimo?.role === 'assistant' && !ultimo.content) copia.pop()
        return [...copia, { role: 'assistant', content: detalle }]
      })
    }
    setLoading(false)
  }, [input, loading, mensajes, contexto, pagaPrimeroActivo, pathname, idioma, imagen, t])

  // Pregunta pendiente de la búsqueda global (#z2): se manda sola en cuanto
  // no hay nada en curso (va DESPUÉS de handleSend, que es el que la usa)
  useEffect(() => {
    if (!pendientePregunta || loading) return
    const texto = pendientePregunta
    setPendientePregunta(null)
    void handleSend(texto)
  }, [pendientePregunta, loading, handleSend])

  /** Quita los botones de confirmación de un mensaje (al decidir el usuario) */
  const quitarAccion = useCallback((msg: Mensaje) => {
    setMensajes(prev => prev.map(m => (m === msg ? { ...m, accion: undefined } : m)))
  }, [])

  /** "Ejecutar": reenvía la petición con la acción confirmada */
  const ejecutarAccion = useCallback((msg: Mensaje, accion: AccionPendiente) => {
    quitarAccion(msg)
    void handleSend(`✅ ${accion.descripcion}`, accion)
  }, [handleSend, quitarAccion])

  /** "Cancelar": se lo dice al asistente para que no vuelva a pedirla */
  const cancelarAccion = useCallback((msg: Mensaje) => {
    quitarAccion(msg)
    void handleSend(t('chat.accionCancelada'))
  }, [handleSend, quitarAccion, t])

  const handleClear = useCallback(async () => {
    // Primer clic: pide confirmación (borra también en el servidor, #22)
    if (!borrarPendiente) {
      setBorrarPendiente(true)
      return
    }
    setBorrarPendiente(false)
    setBorrando(true)
    try {
      await borrarHistorialChat()
      setMensajes([])
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      setMensajes(prev => [...prev, { role: 'assistant', content: t('chat.errorBorrar') }])
    } finally {
      setBorrando(false)
    }
  }, [borrarPendiente, t])

  /** 👍/👎 de una respuesta (#18): se pinta al vuelo y se registra en servidor */
  const valorar = useCallback(async (msg: Mensaje, valor: 'util' | 'no_util') => {
    if (!msg.mensajeId || msg.feedback) return
    setMensajes(prev => prev.map(m => (m === msg ? { ...m, feedback: valor } : m)))
    try {
      const idx = mensajes.indexOf(msg)
      const pregunta = idx > 0 ? mensajes[idx - 1]?.content : undefined
      await enviarFeedback(msg.mensajeId, valor, pregunta)
    } catch {
      // Si no se guardó, se revierte para no dar por hecho algo falso
      setMensajes(prev => prev.map(m => (m === msg ? { ...m, feedback: undefined } : m)))
    }
  }, [mensajes])

  /**
   * Chips contextuales: los de la categoría de la página + los derivados de
   * la sección REAL en la que estás (ver chipsParaRuta en lib/guia-app.ts).
   */
  const accionesRapidas = useMemo(() => chipsParaRuta(pathname, t), [pathname, t])

  const etiquetaContexto = t(CLAVE_CONTEXTO[contexto])

  // "Pensando..." solo hasta que llega el primer token (luego ya se ve escribiendo)
  const ultimoMensaje = mensajes[mensajes.length - 1]
  const esperandoRespuesta = loading
    && (!ultimoMensaje || ultimoMensaje.role === 'user' || ultimoMensaje.content === '')

  if (!abierto) {
    return (
      <Button
        onClick={() => setAbierto(true)}
        className="fixed bottom-20 right-4 z-50 h-14 w-14 rounded-full shadow-lg lg:bottom-6 lg:right-6"
        size="icon"
        aria-label={t('chat.abrirChat')}
      >
        <MessageCircle className="h-6 w-6" aria-hidden="true" />
      </Button>
    )
  }

  return (
    <div
      className={cn(
        'fixed bottom-20 right-4 z-50 flex flex-col rounded-lg border bg-background shadow-xl transition-all duration-300 lg:bottom-6 lg:right-6',
        minimizado ? 'h-14 w-72' : 'h-[480px] w-[calc(100vw-2rem)] max-w-80 sm:w-80'
      )}
    >
      {/* Header */}
      <div className="flex h-14 items-center justify-between border-b px-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
          <span className="text-sm font-semibold">MantiBot</span>
          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
            {etiquetaContexto}
          </Badge>
        </div>
        <div className="flex items-center gap-1">
          {/* Tema claro/oscuro del chat (#p): alterna el tema global */}
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            aria-label={resolvedTheme === 'dark' ? t('chat.temaClaro') : t('chat.temaOscuro')}
            title={resolvedTheme === 'dark' ? t('chat.temaClaro') : t('chat.temaOscuro')}
          >
            {resolvedTheme === 'dark'
              ? <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              : <Moon className="h-3.5 w-3.5" aria-hidden="true" />}
          </Button>
          {pagaPrimeroDisponible && (
            <Button
              variant={pagaPrimeroActivo ? 'default' : 'ghost'}
              size="sm"
              className="h-7 px-2 text-[10px] font-semibold"
              onClick={alternarPagaPrimero}
              aria-pressed={pagaPrimeroActivo}
              title={t('chat.pagaPrimeroTitulo')}
            >
              opencode #1
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setMinimizado(!minimizado)}
            aria-label={minimizado ? t('chat.expandir') : t('chat.minimizar')}
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setAbierto(false)}
            aria-label={t('chat.cerrarChat')}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {!minimizado && (
        <>
          {/* Aviso proactivo: facturas por vencer (#j) */}
          {vencimientos.length > 0 && !avisoDescartado && (
            <div className="m-3 mb-0 rounded-lg border border-amber-300/70 bg-amber-50 p-2 text-[10px] dark:border-amber-700/60 dark:bg-amber-950/40">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-amber-800 dark:text-amber-200">
                  {t('chat.vencimientosTitulo')}
                </p>
                <button
                  onClick={() => setAvisoDescartado(true)}
                  className="text-amber-700 hover:text-amber-900 dark:text-amber-300"
                  aria-label={t('chat.cerrarAviso')}
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
              <ul className="mt-1 space-y-0.5">
                {vencimientos.slice(0, 3).map(v => (
                  <li key={v.id} className="flex items-center justify-between gap-2">
                    <Link
                      href="/gestoria/facturas"
                      className="truncate underline-offset-2 hover:underline"
                    >
                      {v.numero} · {v.emisorReceptor}
                    </Link>
                    <span className="shrink-0 font-medium">
                      {formatEuros(v.total)} · {v.fechaVencimiento.slice(8)}/{v.fechaVencimiento.slice(5, 7)}
                    </span>
                  </li>
                ))}
              </ul>
              <Link
                href="/gestoria/facturas"
                className="mt-1.5 block font-medium text-primary underline-offset-2 hover:underline"
              >
                {t('chat.vencimientosVer')}
              </Link>
            </div>
          )}

          {/* Mensajes */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {mensajes.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                <Sparkles className="h-8 w-8 text-primary" />
                <p className="text-sm font-medium">{t('chat.ayudaEn').replace('{x}', etiquetaContexto.toLowerCase())}</p>
                {/* Onboarding (#z3): qué puede hacer por ti la primera vez */}
                <ul className="space-y-1 text-xs text-muted-foreground">
                  <li>{t('chat.onboarding1')}</li>
                  <li>{t('chat.onboarding2')}</li>
                  <li>{t('chat.onboarding3')}</li>
                </ul>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {accionesRapidas.map((a) => (
                    <Button
                      key={a}
                      variant="outline"
                      size="sm"
                      className="text-xs h-7"
                      onClick={() => void handleSend(a)}
                    >
                      {a}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {mensajes
              .filter((msg) => msg.role === 'user' || msg.content.length > 0 || Boolean(msg.accion))
              .map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={cn(
                    'max-w-[85%] rounded-lg px-3 py-1.5 text-xs',
                    msg.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted'
                  )}
                >
                  {msg.imagen && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={msg.imagen}
                      alt={t('ai.fotoAdjunta')}
                      className="mb-1 max-h-24 w-auto rounded border border-background/30"
                    />
                  )}
                  {msg.role === 'assistant'
                    ? <TextoConRutas texto={msg.content} />
                    : msg.content}
                  {msg.role === 'assistant' && msg.truncado && (
                    <span className="mt-1 block text-[10px] text-amber-600 dark:text-amber-400">
                      {t('chat.truncado')}
                    </span>
                  )}
                  {msg.role === 'assistant' && msg.parcial && (
                    <span className="mt-1 block text-[10px] text-amber-600 dark:text-amber-400">
                      {t('chat.parcial')}
                    </span>
                  )}
                  {msg.role === 'assistant' && nombreProveedor(msg.proveedor) && (
                    <span className="mt-1 block text-[9px] uppercase tracking-wide text-muted-foreground/70">
                      {nombreProveedor(msg.proveedor)}
                    </span>
                  )}
                  {msg.role === 'assistant' && msg.sugerencias && msg.sugerencias.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {msg.sugerencias.map((s, idx) => (
                        <Button
                          key={`${s}-${idx}`}
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[10px]"
                          onClick={() => void handleSend(s)}
                          disabled={loading}
                        >
                          {s}
                        </Button>
                      ))}
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.descarga && (
                    <div className="mt-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 gap-1 px-2 text-[10px]"
                        onClick={() => descargarCsv(msg.descarga!.filas, msg.descarga!.nombre)}
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        {t('chat.descargarCsv')}
                      </Button>
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.mensajeId && (
                    <div className="mt-1.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void valorar(msg, 'util')}
                        disabled={loading || Boolean(msg.feedback)}
                        aria-label={t('chat.util')}
                        title={t('chat.util')}
                        className={cn(
                          'rounded p-1 transition-colors hover:bg-background/70 disabled:opacity-60',
                          msg.feedback === 'util' ? 'text-primary' : 'text-muted-foreground'
                        )}
                      >
                        <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void valorar(msg, 'no_util')}
                        disabled={loading || Boolean(msg.feedback)}
                        aria-label={t('chat.noUtil')}
                        title={t('chat.noUtil')}
                        className={cn(
                          'rounded p-1 transition-colors hover:bg-background/70 disabled:opacity-60',
                          msg.feedback === 'no_util' ? 'text-destructive' : 'text-muted-foreground'
                        )}
                      >
                        <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                      {msg.feedback && (
                        <span className="flex items-center gap-0.5 text-[9px] text-muted-foreground">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          {msg.feedback === 'util' ? t('chat.valoradoOk') : t('chat.valoradoMal')}
                        </span>
                      )}
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.accion && (
                    <div className="mt-1.5 rounded border border-border bg-background/70 p-1.5">
                      <p className="text-[10px] font-medium">{t('chat.pideAccion')}</p>
                      <p className="text-[10px] text-muted-foreground">{msg.accion.descripcion}</p>
                      <div className="mt-1.5 flex gap-1">
                        <Button
                          size="sm"
                          className="h-6 px-2 text-[10px]"
                          onClick={() => ejecutarAccion(msg, msg.accion!)}
                          disabled={loading}
                        >
                          {t('chat.ejecutar')}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[10px]"
                          onClick={() => cancelarAccion(msg)}
                          disabled={loading}
                        >
                          {t('chat.cancelar')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {esperandoRespuesta && (
              <div className="flex justify-start">
                <div className="rounded-lg bg-muted px-3 py-1.5 text-xs text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  {t('ai.pensando')}
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Acciones rápidas */}
          {mensajes.length === 0 && (
            <div className="border-t px-3 py-2">
              <p className="text-[10px] text-muted-foreground mb-1.5">{t('chat.accionesRapidas')}</p>
              <div className="flex flex-wrap gap-1">
                {accionesRapidas.map((a) => (
                  <Button
                    key={a}
                    variant="outline"
                    size="sm"
                    className="text-[11px] h-6 px-2"
                    onClick={() => void handleSend(a)}
                  >
                    {a}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Input */}
          <div className="border-t p-3">
            {(imagen || errorImagen) && (
              <div className="mb-1.5 flex items-center gap-2">
                {imagen && (
                  <span className="flex items-center gap-1.5 rounded border bg-muted px-1.5 py-1 text-[10px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imagen} alt={t('ai.fotoAdjunta')} className="h-6 w-6 rounded object-cover" />
                    {t('ai.fotoAdjunta')}
                    <button
                      onClick={() => setImagen(null)}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label={t('ai.quitarFoto')}
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                )}
                {errorImagen && (
                  <span className="text-[10px] text-destructive">{errorImagen}</span>
                )}
              </div>
            )}
            <div className="flex gap-1.5">
              <input
                ref={inputFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  adjuntarImagen(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              {speech.soportado && (
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn('h-8 w-8 shrink-0', speech.escuchando && 'text-destructive')}
                  onClick={() => (speech.escuchando ? speech.parar() : speech.iniciar())}
                  disabled={loading || !auth}
                  aria-label={speech.escuchando ? t('chat.dejarDeDictar') : t('chat.dictar')}
                  title={speech.escuchando ? t('chat.dejarDeDictar') : t('chat.dictar')}
                >
                  {speech.escuchando ? (
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" aria-hidden="true" />
                  ) : (
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={() => inputFileRef.current?.click()}
                disabled={loading || !auth}
                aria-label={t('ai.adjuntarFoto')}
                title={t('ai.adjuntarFoto')}
              >
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>              <Input
                placeholder={auth ? t('ai.placeholder') : t('chat.iniciaSesion')}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSend()}
                disabled={loading || !auth}
                className="h-8 text-xs"
              />
              <Button
                onClick={() => void handleSend()}
                disabled={loading || (!input.trim() && !imagen) || !auth}
                size="icon"
                className="h-8 w-8 shrink-0"
                aria-label={t('ai.enviarMensaje')}
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
            {speech.error && (
              <p className="mt-1 text-[10px] text-destructive">{t('chat.errorDictado')}</p>
            )}
            {mensajes.length > 0 && (
              <button
                onClick={() => void handleClear()}
                disabled={borrando}
                className={cn(
                  'mt-1.5 text-[10px] hover:text-foreground disabled:opacity-60',
                  borrarPendiente ? 'font-semibold text-destructive' : 'text-muted-foreground'
                )}
              >
                {borrarPendiente ? t('chat.confirmarBorrar') : t('chat.limpiarHistorial')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
