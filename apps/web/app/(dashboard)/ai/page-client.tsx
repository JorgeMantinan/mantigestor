'use client'

import { useState, useCallback, useRef, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/contexts/language-context'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Send, Sparkles, AlertCircle } from 'lucide-react'
import { TextoConRutas } from '@/components/ai/texto-con-rutas'
import { nombreProveedor } from '@/lib/guia-app'

interface Mensaje {
  role: 'user' | 'assistant'
  content: string
  /** Slot que respondió (badge "OpenCode Go", "Cloudflare"…) */
  proveedor?: string | null
  /** La respuesta se cortó por límite de tokens */
  truncado?: boolean
}

export default function AiPage() {
  const { t, idioma } = useLanguage()
  const [mensajes, setMensajes] = useState<Mensaje[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [auth, setAuth] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const getSupabase = useCallback(() => createClient(), [])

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
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [mensajes])

  const handleSend = async () => {
    if (!input.trim() || loading) return
    const userMsg = input.trim()
    setInput('')
    setMensajes((prev) => [...prev, { role: 'user', content: userMsg }])
    setLoading(true)

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mensaje: userMsg,
          historial: mensajes.slice(-6),
          // Situar la respuesta en esta pantalla y en el idioma del usuario
          ruta: '/ai',
          idioma,
        }),
      })

      if (!res.ok) throw new Error(t('ai.errorConexion'))

      const { respuesta, proveedor, truncado } = await res.json()
      setMensajes((prev) => [...prev, {
        role: 'assistant',
        content: respuesta,
        proveedor: proveedor ?? null,
        truncado: Boolean(truncado),
      }])
    } catch {
      setMensajes((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: t('ai.errorProcesando'),
        },
      ])
    }
    setLoading(false)
  }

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
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">MantiBot</CardTitle>
            <CardDescription>— {t('ai.asistenteConIA')}</CardDescription>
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
                <div className="flex flex-wrap justify-center gap-2">
                  {sugerencias.map((s) => (
                    <Button
                      key={s}
                      variant="outline"
                      size="sm"
                      onClick={() => { setInput(s); handleSend() }}
                    >
                      {s}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {mensajes.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[80%] rounded-lg px-4 py-2 text-sm ${
                    msg.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted'
                  }`}
                >
                  {msg.role === 'assistant'
                    ? <TextoConRutas texto={msg.content} />
                    : msg.content}
                  {msg.role === 'assistant' && msg.truncado && (
                    <span className="mt-1 block text-xs text-amber-600 dark:text-amber-400">
                      ⚠ Respuesta cortada por el límite de tokens: pregunta «continúa».
                    </span>
                  )}
                  {msg.role === 'assistant' && nombreProveedor(msg.proveedor) && (
                    <span className="mt-1 block text-[10px] uppercase tracking-wide text-muted-foreground/70">
                      {nombreProveedor(msg.proveedor)}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="rounded-lg bg-muted px-4 py-2 text-sm text-muted-foreground">
                  <span className="animate-pulse">{t('ai.pensando')}</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="border-t p-4">
            <div className="flex gap-2">
              <Input
                placeholder={t('ai.placeholder')}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                disabled={loading || !auth}
              />
              <Button onClick={handleSend} disabled={loading || !input.trim() || !auth} aria-label={t('ai.enviarMensaje')}>
                <Send className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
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
