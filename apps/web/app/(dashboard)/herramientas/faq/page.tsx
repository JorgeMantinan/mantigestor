'use client'

import { useState, useRef, useEffect } from 'react'
import { useLanguage } from '@/contexts/language-context'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Send, Sparkles, ChevronDown, ChevronRight, HelpCircle } from 'lucide-react'

interface FaqItem {
  id: string
  pregunta: string
  respuesta: string
}

interface Categoria {
  id: string
  nombre: string
  items: FaqItem[]
}

export default function FaqPage() {
  const { t } = useLanguage()
  const [categoriaActiva, setCategoriaActiva] = useState<string | null>(null)
  const [preguntaIA, setPreguntaIA] = useState('')
  const [, setRespuestaIA] = useState('')
  const [loadingIA, setLoadingIA] = useState(false)
  const [historial, setHistorial] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([])
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [historial])

  const FAQ_DATA: Categoria[] = [
    {
      id: 'iva',
      nombre: 'IVA',
      items: [
        { id: 'iva1', pregunta: t('faq.iva1Pregunta'), respuesta: t('faq.iva1Respuesta') },
        { id: 'iva2', pregunta: t('faq.iva2Pregunta'), respuesta: t('faq.iva2Respuesta') },
        { id: 'iva3', pregunta: t('faq.iva3Pregunta'), respuesta: t('faq.iva3Respuesta') },
        { id: 'iva4', pregunta: t('faq.iva4Pregunta'), respuesta: t('faq.iva4Respuesta') },
      ],
    },
    {
      id: 'irpf',
      nombre: 'IRPF',
      items: [
        { id: 'irpf1', pregunta: t('faq.irpf1Pregunta'), respuesta: t('faq.irpf1Respuesta') },
        { id: 'irpf2', pregunta: t('faq.irpf2Pregunta'), respuesta: t('faq.irpf2Respuesta') },
        { id: 'irpf3', pregunta: t('faq.irpf3Pregunta'), respuesta: t('faq.irpf3Respuesta') },
        { id: 'irpf4', pregunta: t('faq.irpf4Pregunta'), respuesta: t('faq.irpf4Respuesta') },
      ],
    },
    {
      id: 'modelo303',
      nombre: 'Modelo 303',
      items: [
        { id: 'm303a', pregunta: t('faq.modelo303aPregunta'), respuesta: t('faq.modelo303aRespuesta') },
        { id: 'm303b', pregunta: t('faq.modelo303bPregunta'), respuesta: t('faq.modelo303bRespuesta') },
        { id: 'm303c', pregunta: t('faq.modelo303cPregunta'), respuesta: t('faq.modelo303cRespuesta') },
      ],
    },
    {
      id: 'facturacion',
      nombre: t('faq.catFacturacion'),
      items: [
        { id: 'fact1', pregunta: t('faq.facturacion1Pregunta'), respuesta: t('faq.facturacion1Respuesta') },
        { id: 'fact2', pregunta: t('faq.facturacion2Pregunta'), respuesta: t('faq.facturacion2Respuesta') },
        { id: 'fact3', pregunta: t('faq.facturacion3Pregunta'), respuesta: t('faq.facturacion3Respuesta') },
      ],
    },
    {
      id: 'nominas',
      nombre: t('faq.catNominas'),
      items: [
        { id: 'nom1', pregunta: t('faq.nominas1Pregunta'), respuesta: t('faq.nominas1Respuesta') },
        { id: 'nom2', pregunta: t('faq.nominas2Pregunta'), respuesta: t('faq.nominas2Respuesta') },
        { id: 'nom3', pregunta: t('faq.nominas3Pregunta'), respuesta: t('faq.nominas3Respuesta') },
      ],
    },
  ]

  const toggleCategoria = (id: string) => {
    setCategoriaActiva(prev => prev === id ? null : id)
  }

  const preguntarIA = async () => {
    if (!preguntaIA.trim() || loadingIA) return
    const pregunta = preguntaIA.trim()
    setPreguntaIA('')
    setHistorial(prev => [...prev, { role: 'user', content: pregunta }])
    setLoadingIA(true)

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mensaje: t('faq.mensajeIA').replace('{pregunta}', pregunta),
          historial: historial.slice(-4),
          // Situar la respuesta en esta pantalla
          ruta: '/herramientas/faq',
        }),
      })
      if (!res.ok) throw new Error('Error')
      const { respuesta } = await res.json()
      setHistorial(prev => [...prev, { role: 'assistant', content: respuesta }])
      setRespuestaIA(respuesta)
    } catch {
      setHistorial(prev => [...prev, { role: 'assistant', content: t('faq.errorChat') }])
      setRespuestaIA(t('faq.errorChat'))
    }
    setLoadingIA(false)
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-heading font-bold tracking-tight">{t('faq.titulo')}</h1>
        <p className="text-muted-foreground">{t('faq.subtitulo')}</p>
      </div>

      {/* FAQ por categorías */}
      <div className="space-y-3">
        {FAQ_DATA.map(cat => (
          <Card key={cat.id}>
            <button
              className="w-full text-left"
              onClick={() => toggleCategoria(cat.id)}
            >
              <CardHeader className="py-3 flex flex-row items-center justify-between">
                <CardTitle className="text-base">{cat.nombre}</CardTitle>
                {categoriaActiva === cat.id
                  ? <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  : <ChevronRight className="h-4 w-4 text-muted-foreground" />
                }
              </CardHeader>
            </button>
            {categoriaActiva === cat.id && (
              <CardContent className="space-y-4 pt-0">
                {cat.items.map(item => (
                  <details key={item.id} className="group rounded-lg border p-3">
                    <summary className="cursor-pointer font-medium text-sm flex items-center gap-2">
                      <HelpCircle className="h-4 w-4 text-primary shrink-0" />
                      {item.pregunta}
                    </summary>
                    <p className="mt-2 text-sm text-muted-foreground leading-relaxed pl-6">
                      {item.respuesta}
                    </p>
                  </details>
                ))}
              </CardContent>
            )}
          </Card>
        ))}
      </div>

      {/* IA Chat */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">{t('faq.preguntarIA')}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {historial.length > 0 && (
            <div className="max-h-64 overflow-y-auto space-y-3">
              {historial.map((msg, i) => (
                <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[80%] rounded-lg px-4 py-2 text-sm ${msg.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                    {msg.content}
                  </div>
                </div>
              ))}
              {loadingIA && (
                <div className="flex justify-start">
                  <div className="rounded-lg bg-muted px-4 py-2 text-sm text-muted-foreground">
                    <span className="animate-pulse">{t('faq.pensando')}</span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
          <div className="flex gap-2">
            <Input
              placeholder={t('faq.placeholderPregunta')}
              value={preguntaIA}
              onChange={e => setPreguntaIA(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && preguntarIA()}
              disabled={loadingIA}
            />
            <Button onClick={preguntarIA} disabled={loadingIA || !preguntaIA.trim()} aria-label={t('faq.enviarPregunta')}>
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
