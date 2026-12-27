'use client'

import { useState, useCallback, useRef, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/contexts/language-context'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Send, Sparkles, AlertCircle, Paperclip, X, ThumbsUp, ThumbsDown, Check, Download, Mic } from 'lucide-react'
import { TextoConRutas } from '@/components/ai/texto-con-rutas'
import { nombreProveedor } from '@/lib/guia-app'
import { enviarChat, enviarFeedback, borrarHistorialChat, cargarHistorialChat, type AccionPendiente } from '@/lib/ai-chat-client'
import { reportarErrorCliente } from '@/lib/errores'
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
  /** Foto adjunta (data URL) para mostrarla en la burbuja del usuario */
  imagen?: string
  /** Acción de escritura pendiente de "Ejecutar" */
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

export default function AiPage() {
  const { t, idioma } = useLanguage()
  const [mensajes, setMensajes] = useState<Mensaje[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [auth, setAuth] = useState(false)
  const [imagen, setImagen] = useState<string | null>(null)
  const [errorImagen, setErrorImagen] = useState<string | null>(null)
  const [borrarPendiente, setBorrarPendiente] = useState(false)
  const [borrando, setBorrando] = useState(false)
  const [cargandoHistorial, setCargandoHistorial] = useState(false)
  /** Dictado por voz (#m): Web Speech API en el idioma de la interfaz */
  const speech = useSpeechRecognition({ lang: IDIOMAS_VOZ[idioma] ?? 'es-ES' })
  const dictadoActivoRef = useRef(false)
  const inputFileRef = useRef<HTMLInputElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const getSupabase = useCallback(() => createClient(), [])

  /** "opencode #1" (IA de pago la primera): misma clave que el widget */
  const [pagaPrimeroDisponible, setPagaPrimeroDisponible] = useState(false)
  const [pagaPrimeroActivo, setPagaPrimeroActivo] = useState(false)

  const sugerencias = [
    t('ai.sugerencia1'),
    t('ai.sugerencia2'),
    t('ai.sugerencia3'),
    t('ai.sugerencia4'),
  ]

  useEffect(() => {
    getSupabase().auth.getUser().then(({ data: { user } }) => setAuth(!!user))
  }, [getSupabase])

  useEffect(() => {
    try {
      setPagaPrimeroActivo(localStorage.getItem('mantigestor_opencode_primero') === '1')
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
        localStorage.setItem('mantigestor_opencode_primero', nuevo ? '1' : '0')
      } catch { /* sin localStorage */ }
      return nuevo
    })
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [mensajes])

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

  /** Valida y lee una foto del usuario como data URL (mismo criterio que el servidor) */
  const adjuntarImagen = (file?: File | null) => {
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
  }

  const handleSend = async (msg?: string, confirmar?: AccionPendiente) => {
    const texto = (msg ?? input).trim()
    if (loading) return
    if (!confirmar && !texto && !imagen) return
    const fotoAdjunta = confirmar ? null : imagen
    const contenido = texto || t('ai.describeFoto')
    setInput('')
    setImagen(null)
    setErrorImagen(null)
    setMensajes((prev) => [...prev, {
      role: 'user',
      content: texto || t('ai.fotoAdjunta'),
      ...(fotoAdjunta ? { imagen: fotoAdjunta } : {}),
    }])
    // Hueco de la respuesta que se irá rellenando token a token
    setMensajes((prev) => [...prev, { role: 'assistant', content: '' }])
    setLoading(true)

    const actualizarUltimo = (cambio: (m: Mensaje) => Mensaje) => {
      setMensajes((prev) => {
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
        // Situar la respuesta en esta pantalla y en el idioma del usuario
        ruta: '/ai',
        idioma,
        // "opencode #1": el servidor revalida que el correo tenga permiso
        pagaPrimero: pagaPrimeroActivo,
        ...(fotoAdjunta ? { imagen: fotoAdjunta } : {}),
        // Acción confirmada por el usuario → el servidor la ejecuta
        ...(confirmar
          ? { confirmarAccion: { herramienta: confirmar.herramienta, argumentos: confirmar.argumentos } }
          : {}),
      }, (token) => actualizarUltimo((m) => ({ ...m, content: m.content + token })))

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
      if (e instanceof Error && (e.message === 'Error de conexión' || e.message.startsWith('La respuesta se cortó'))) {
        reportarErrorCliente('/ai', e)
      }
      // Si el servidor manda un error concreto (límite mensual, rate limit…)
      // se muestra tal cual; si no, el genérico traducido
      const detalle = e instanceof Error && e.message && e.message !== 'Error de conexión'
        ? e.message
        : t('ai.errorProcesando')
      setMensajes((prev) => {
        const copia = prev.slice()
        const ultimo = copia[copia.length - 1]
        if (ultimo?.role === 'assistant' && !ultimo.content) copia.pop()
        return [...copia, { role: 'assistant', content: detalle }]
      })
    }
    setLoading(false)
  }

  /** Quita los botones de confirmación de un mensaje (al decidir el usuario) */
  const quitarAccion = (msg: Mensaje) => {
    setMensajes(prev => prev.map(m => (m === msg ? { ...m, accion: undefined } : m)))
  }

  /** "Ejecutar": reenvía la petición con la acción confirmada */
  const ejecutarAccion = (msg: Mensaje, accion: AccionPendiente) => {
    quitarAccion(msg)
    void handleSend(`✅ ${accion.descripcion}`, accion)
  }

  /** "Cancelar": se lo dice al asistente para que no vuelva a pedirla */
  const cancelarAccion = (msg: Mensaje) => {
    quitarAccion(msg)
    void handleSend(t('chat.accionCancelada'))
  }

  /** 👍/👎 de una respuesta (#18): se pinta al vuelo y se registra en servidor */
  const valorar = async (msg: Mensaje, valor: 'util' | 'no_util') => {
    if (!msg.mensajeId || msg.feedback) return
    setMensajes(prev => prev.map(m => (m === msg ? { ...m, feedback: valor } : m)))
    try {
      const idx = mensajes.indexOf(msg)
      const pregunta = idx > 0 ? mensajes[idx - 1]?.content : undefined
      await enviarFeedback(msg.mensajeId, valor, pregunta)
    } catch {
      setMensajes(prev => prev.map(m => (m === msg ? { ...m, feedback: undefined } : m)))
    }
  }

  /** Borra TODO el historial también en el servidor (#22, RGPD) */
  const borrarHistorial = async () => {
    if (!borrarPendiente) {
      setBorrarPendiente(true)
      return
    }
    setBorrarPendiente(false)
    setBorrando(true)
    try {
      await borrarHistorialChat()
      setMensajes([])
    } catch {
      setMensajes(prev => [...prev, { role: 'assistant', content: t('chat.errorBorrar') }])
    } finally {
      setBorrando(false)
    }
  }

  /**
   * Reanuda la conversación desde el servidor (#l): añade por delante los
   * mensajes que aún no están en pantalla (útil al abrir /ai en otro
   * navegador o tras limpiar el historial local).
   */
  const cargarHistorial = async () => {
    setCargandoHistorial(true)
    try {
      const servidor = await cargarHistorialChat(50)
      setMensajes(prev => {
        const claves = new Set(prev.map(m => `${m.role}|${m.content}`))
        const antiguos = servidor
          .filter(m => !claves.has(`${m.role}|${m.content}`))
          .map(m => ({ role: m.role, content: m.content }))
        return [...antiguos, ...prev]
      })
    } catch {
      setMensajes(prev => [...prev, { role: 'assistant', content: t('chat.errorCargarHistorial') }])
    } finally {
      setCargandoHistorial(false)
    }
  }

  // "Pensando..." solo hasta que llega el primer token
  const ultimoMensaje = mensajes[mensajes.length - 1]
  const esperandoRespuesta = loading
    && (!ultimoMensaje || ultimoMensaje.role === 'user' || ultimoMensaje.content === '')

  return (
    <div className="mx-auto flex h-[calc(100vh-8rem)] max-w-4xl flex-col space-y-4">
      <div>
        <h1 className="text-3xl font-heading font-bold tracking-tight">{t('ai.titulo')}</h1>
        <p className="text-muted-foreground">
          {t('ai.subtitulo')}
        </p>
      </div>

      <Card className="flex flex-1 flex-col overflow-hidden">
        <CardHeader className="border-b pb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
              <CardTitle className="text-base">MantiBot</CardTitle>
              <CardDescription>— {t('ai.asistenteConIA')}</CardDescription>
            </div>
            <div className="flex items-center gap-1">
              {mensajes.length === 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void cargarHistorial()}
                  disabled={cargandoHistorial}
                  className="text-xs text-muted-foreground"
                >
                  {cargandoHistorial ? t('chat.cargandoHistorial') : t('chat.cargarHistorial')}
                </Button>
              )}
              {mensajes.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void borrarHistorial()}
                  disabled={borrando}
                  className={cn(
                    'text-xs',
                    borrarPendiente ? 'font-semibold text-destructive' : 'text-muted-foreground'
                  )}
                >
                  {borrarPendiente ? t('chat.confirmarBorrar') : t('chat.limpiarHistorial')}
                </Button>
              )}
              {/* "opencode #1": igual que en el widget flotante */}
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
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col overflow-hidden p-0">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {mensajes.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-6 text-center">
                <Sparkles className="h-12 w-12 text-primary" />
                <div>
                  <p className="text-lg font-medium">{t('ai.quePuedoAyudar')}</p>
                  <p className="text-sm text-muted-foreground mt-1">
                    {t('ai.preguntaTemaFiscal')}
                  </p>
                </div>
                {/* Onboarding (#z3): qué puede hacer por el asistente */}
                <ul className="space-y-1 text-sm text-muted-foreground">
                  <li>{t('chat.onboarding1')}</li>
                  <li>{t('chat.onboarding2')}</li>
                  <li>{t('chat.onboarding3')}</li>
                </ul>
                <div className="flex flex-wrap justify-center gap-2">
                  {sugerencias.map((s) => (
                    <Button
                      key={s}
                      variant="outline"
                      size="sm"
                      onClick={() => { setInput(s); void handleSend(s) }}
                    >
                      {s}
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
                  className={`max-w-[80%] rounded-lg px-4 py-2 text-sm ${
                    msg.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted'
                  }`}
                >
                  {msg.imagen && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={msg.imagen}
                      alt={t('ai.fotoAdjunta')}
                      className="mb-2 max-h-40 w-auto rounded border border-background/30"
                    />
                  )}
                  {msg.role === 'assistant'
                    ? <TextoConRutas texto={msg.content} />
                    : msg.content}
                  {msg.role === 'assistant' && msg.truncado && (
                    <span className="mt-1 block text-xs text-amber-600 dark:text-amber-400">
                      ⚠ Respuesta cortada por el límite de tokens: pregunta «continúa».
                    </span>
                  )}
                  {msg.role === 'assistant' && msg.parcial && (
                    <span className="mt-1 block text-xs text-amber-600 dark:text-amber-400">
                      ⚠ Se cortó la conexión a mitad de respuesta: inténtalo de nuevo.
                    </span>
                  )}
                  {msg.role === 'assistant' && nombreProveedor(msg.proveedor) && (
                    <span className="mt-1 block text-[10px] uppercase tracking-wide text-muted-foreground/70">
                      {nombreProveedor(msg.proveedor)}
                    </span>
                  )}
                  {msg.role === 'assistant' && msg.sugerencias && msg.sugerencias.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {msg.sugerencias.map((s, idx) => (
                        <Button
                          key={`${s}-${idx}`}
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => void handleSend(s)}
                          disabled={loading}
                        >
                          {s}
                        </Button>
                      ))}
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.descarga && (
                    <div className="mt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1.5 px-2.5 text-xs"
                        onClick={() => descargarCsv(msg.descarga!.filas, msg.descarga!.nombre)}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('chat.descargarCsv')}
                      </Button>
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.mensajeId && (
                    <div className="mt-2 flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => void valorar(msg, 'util')}
                        disabled={loading || Boolean(msg.feedback)}
                        aria-label={t('chat.util')}
                        title={t('chat.util')}
                      >
                        <ThumbsUp className={cn('h-3.5 w-3.5', msg.feedback === 'util' ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => void valorar(msg, 'no_util')}
                        disabled={loading || Boolean(msg.feedback)}
                        aria-label={t('chat.noUtil')}
                        title={t('chat.noUtil')}
                      >
                        <ThumbsDown className={cn('h-3.5 w-3.5', msg.feedback === 'no_util' ? 'text-destructive' : 'text-muted-foreground')} aria-hidden="true" />
                      </Button>
                      {msg.feedback && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          {msg.feedback === 'util' ? t('chat.valoradoOk') : t('chat.valoradoMal')}
                        </span>
                      )}
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.accion && (
                    <div className="mt-2 rounded border border-border bg-background/70 p-2">
                      <p className="text-xs font-medium">{t('chat.pideAccion')}</p>
                      <p className="text-xs text-muted-foreground">{msg.accion.descripcion}</p>
                      <div className="mt-2 flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => ejecutarAccion(msg, msg.accion!)}
                          disabled={loading}
                        >
                          {t('chat.ejecutar')}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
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
                <div className="rounded-lg bg-muted px-4 py-2 text-sm text-muted-foreground">
                  <span className="animate-pulse">{t('ai.pensando')}</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="border-t p-4">
            {(imagen || errorImagen) && (
              <div className="mb-2 flex items-center gap-2">
                {imagen && (
                  <span className="flex items-center gap-1.5 rounded border bg-muted px-2 py-1 text-xs">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imagen} alt={t('ai.fotoAdjunta')} className="h-7 w-7 rounded object-cover" />
                    {t('ai.fotoAdjunta')}
                    <button
                      onClick={() => setImagen(null)}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label={t('ai.quitarFoto')}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </span>
                )}
                {errorImagen && (
                  <span className="text-xs text-destructive">{errorImagen}</span>
                )}
              </div>
            )}
            <div className="flex gap-2">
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
                  className={cn('h-10 w-10 shrink-0', speech.escuchando && 'text-destructive')}
                  onClick={() => (speech.escuchando ? speech.parar() : speech.iniciar())}
                  disabled={loading || !auth}
                  aria-label={speech.escuchando ? t('chat.dejarDeDictar') : t('chat.dictar')}
                  title={speech.escuchando ? t('chat.dejarDeDictar') : t('chat.dictar')}
                >
                  {speech.escuchando ? (
                    <span className="h-3 w-3 animate-pulse rounded-full bg-destructive" aria-hidden="true" />
                  ) : (
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  )}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => inputFileRef.current?.click()}
                disabled={loading || !auth}
                aria-label={t('ai.adjuntarFoto')}
                title={t('ai.adjuntarFoto')}
              >
                <Paperclip className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Input
                placeholder={t('ai.placeholder')}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSend()}
                disabled={loading || !auth}
              />
              <Button onClick={() => void handleSend()} disabled={loading || (!input.trim() && !imagen) || !auth} aria-label={t('ai.enviarMensaje')}>
                <Send className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            {speech.error && (
              <p className="mt-2 text-xs text-destructive">{t('chat.errorDictado')}</p>
            )}
            {!auth && (
              <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                <AlertCircle className="h-3 w-3" />
                {t('ai.iniciSesion')}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
