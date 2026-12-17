'use client'

import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { MessageCircle, Send, X, Minimize2, Sparkles, Loader2, Paperclip } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useLanguage } from '@/contexts/language-context'
import { TextoConRutas } from '@/components/ai/texto-con-rutas'
import { nombreProveedor } from '@/lib/guia-app'
import { enviarChat } from '@/lib/ai-chat-client'
import { cn } from '@/lib/utils'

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
}

/** Mismos formatos y límite que el servidor (jpeg/png/webp/gif,5 MB) */
const TIPOS_IMAGEN_CHAT = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const TAMANO_IMAGEN_CHAT = 5 * 1024 * 1024

type ContextoPagina = 'facturas' | 'fiscal' | 'nominas' | 'alquiler' | 'general'

const ACCIONES_RAPIDAS: Record<ContextoPagina, string[]> = {
  facturas: ['Crear factura', '¿Qué facturas tengo pendientes?'],
  fiscal: ['¿Qué modelos tengo que presentar?', 'Calcular IRPF'],
  nominas: ['Calcular nómina', '¿Qué retenciones aplico?'],
  alquiler: ['Calcular gastos deducibles', '¿Cómo declaro el alquiler?'],
  general: ['¿Qué puedo deducir?', 'Resumen del mes'],
}

const STORAGE_KEY = 'mantigestor_chat_historial'
/** Clave local del botón "opencode #1" (IA de pago la primera) */
const CLAVE_PAGA_PRIMERO = 'mantigestor_opencode_primero'

function detectarContexto(pathname: string): ContextoPagina {
  if (pathname.includes('/gestoria/facturas') || pathname.includes('/facturas')) return 'facturas'
  if (pathname.includes('/fiscal') || pathname.includes('/gestoria/trimestres') || pathname.includes('/gestoria/renta')) return 'fiscal'
  if (pathname.includes('/nominas')) return 'nominas'
  if (pathname.includes('/alquiler')) return 'alquiler'
  return 'general'
}

function contextoLabel(ctx: ContextoPagina): string {
  switch (ctx) {
    case 'facturas': return 'Facturas'
    case 'fiscal': return 'Fiscal'
    case 'nominas': return 'Nóminas'
    case 'alquiler': return 'Alquiler'
    case 'general': return 'General'
  }
}

export function ContextualChat() {
  const pathname = usePathname()
  const { idioma } = useLanguage()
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

  useEffect(() => {
    // Debounce: durante el streaming se emiten tokens a decenas por segundo
    const guardado = setTimeout(() => {
      if (mensajes.length === 0) return
      // Las fotos no se guardan en localStorage (pesan MB y no caben en la cuota)
      const paraGuardar = mensajes.slice(-50).map(m =>
        m.imagen ? { ...m, imagen: undefined } : m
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
      setErrorImagen('Formato no admitido (jpeg/png/webp/gif).')
      return
    }
    if (file.size > TAMANO_IMAGEN_CHAT) {
      setErrorImagen('La foto supera los 5 MB.')
      return
    }
    setErrorImagen(null)
    const lector = new FileReader()
    lector.onload = () => setImagen(String(lector.result))
    lector.onerror = () => setErrorImagen('No se ha podido leer la imagen.')
    lector.readAsDataURL(file)
  }, [])

  const handleSend = useCallback(async (msg?: string) => {
    const texto = (msg ?? input).trim()
    if ((!texto && !imagen) || loading) return
    const fotoAdjunta = imagen
    const contenido = texto || 'Describe esta foto'
    setInput('')
    setImagen(null)
    setErrorImagen(null)
    setMensajes(prev => [...prev, {
      role: 'user',
      content: texto || '📷 Foto adjunta',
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
      }, token => actualizarUltimo(m => ({ ...m, content: m.content + token })))

      actualizarUltimo(() => ({
        role: 'assistant',
        content: r.respuesta,
        proveedor: r.proveedor,
        truncado: r.truncado,
        parcial: r.parcial,
      }))
    } catch {
      // Se retira el hueco vacío y se explica el error
      setMensajes(prev => {
        const copia = prev.slice()
        const ultimo = copia[copia.length - 1]
        if (ultimo?.role === 'assistant' && !ultimo.content) copia.pop()
        return [...copia, { role: 'assistant', content: 'Lo siento, hubo un error. Inténtalo de nuevo.' }]
      })
    }
    setLoading(false)
  }, [input, loading, mensajes, contexto, pagaPrimeroActivo, pathname, idioma, imagen])

  const handleClear = useCallback(() => {
    setMensajes([])
    localStorage.removeItem(STORAGE_KEY)
  }, [])

  const accionesRapidas = ACCIONES_RAPIDAS[contexto]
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
        aria-label="Abrir chat contextual"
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
            {contextoLabel(contexto)}
          </Badge>
        </div>
        <div className="flex items-center gap-1">
          {pagaPrimeroDisponible && (
            <Button
              variant={pagaPrimeroActivo ? 'default' : 'ghost'}
              size="sm"
              className="h-7 px-2 text-[10px] font-semibold"
              onClick={alternarPagaPrimero}
              aria-pressed={pagaPrimeroActivo}
              title="Priorizar la IA de pago (OpenCode Go)"
            >
              opencode #1
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setMinimizado(!minimizado)}
            aria-label={minimizado ? 'Expandir' : 'Minimizar'}
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setAbierto(false)}
            aria-label="Cerrar chat"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {!minimizado && (
        <>
          {/* Mensajes */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {mensajes.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                <Sparkles className="h-8 w-8 text-primary" />
                <p className="text-sm font-medium">¿En qué puedo ayudarte en {contextoLabel(contexto).toLowerCase()}?</p>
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
              .filter((msg) => msg.role === 'user' || msg.content.length > 0)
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
                      alt="Foto adjunta"
                      className="mb-1 max-h-24 w-auto rounded border border-background/30"
                    />
                  )}
                  {msg.role === 'assistant'
                    ? <TextoConRutas texto={msg.content} />
                    : msg.content}
                  {msg.role === 'assistant' && msg.truncado && (
                    <span className="mt-1 block text-[10px] text-amber-600 dark:text-amber-400">
                      ⚠ Respuesta cortada por el límite de tokens: pregunta «continúa».
                    </span>
                  )}
                  {msg.role === 'assistant' && msg.parcial && (
                    <span className="mt-1 block text-[10px] text-amber-600 dark:text-amber-400">
                      ⚠ Se cortó la conexión a mitad de respuesta: inténtalo de nuevo.
                    </span>
                  )}
                  {msg.role === 'assistant' && nombreProveedor(msg.proveedor) && (
                    <span className="mt-1 block text-[9px] uppercase tracking-wide text-muted-foreground/70">
                      {nombreProveedor(msg.proveedor)}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {esperandoRespuesta && (
              <div className="flex justify-start">
                <div className="rounded-lg bg-muted px-3 py-1.5 text-xs text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Pensando...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Acciones rápidas */}
          {mensajes.length === 0 && (
            <div className="border-t px-3 py-2">
              <p className="text-[10px] text-muted-foreground mb-1.5">Acciones rápidas:</p>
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
                    <img src={imagen} alt="Vista previa" className="h-6 w-6 rounded object-cover" />
                    Foto adjunta
                    <button
                      onClick={() => setImagen(null)}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label="Quitar foto"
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
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={() => inputFileRef.current?.click()}
                disabled={loading || !auth}
                aria-label="Adjuntar foto"
                title="Adjuntar foto (jpeg/png/webp/gif, máx. 5 MB)"
              >
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Input
                placeholder={auth ? 'Escribe tu pregunta...' : 'Inicia sesión para usar el chat'}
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
                aria-label="Enviar mensaje"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
            {mensajes.length > 0 && (
              <button
                onClick={handleClear}
                className="mt-1.5 text-[10px] text-muted-foreground hover:text-foreground"
              >
                Limpiar historial
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
