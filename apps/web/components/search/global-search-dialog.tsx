'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Search, Receipt, Home, Users, ArrowRight, Clock, Trash2, LayoutDashboard, Sparkles } from 'lucide-react'
import { preguntarAlAsistente } from '@/lib/chat-eventos'
import { useLanguage } from '@/contexts/language-context'

interface SearchResult {
  id: string
  titulo: string
  subtitulo: string
  href: string
  tipo: 'factura' | 'propiedad' | 'nomina' | 'pagina' | 'ia'
}

interface SearchPage {
  label: string
  href: string
  keywords: string[]
}

function paginas(t: (clave: string) => string): SearchPage[] {
  return [
    { label: t('nav.panel'), href: '/dashboard', keywords: ['panel', 'inicio', 'dashboard'] },
    { label: t('nav.facturas'), href: '/gestoria/facturas', keywords: ['factura', 'recibo', 'invoice'] },
    { label: t('nav.nominas'), href: '/nominas', keywords: ['nomina', 'empleado', 'sueldo'] },
    { label: t('nav.alquiler'), href: '/alquiler', keywords: ['alquiler', 'propiedad', 'inquilino'] },
    { label: t('nav.fiscal'), href: '/fiscal', keywords: ['fiscal', 'modelo', 'iva', 'irpf'] },
    { label: t('commandPalette.modelo303'), href: '/fiscal?seccion=modelo303', keywords: ['303', 'iva trimestral'] },
    { label: t('commandPalette.modelo130'), href: '/fiscal?seccion=modelo130', keywords: ['130', 'pago fraccionado'] },
    { label: t('commandPalette.modelo111'), href: '/fiscal?seccion=modelo111', keywords: ['111', 'retenciones'] },
    { label: t('commandPalette.modelo100'), href: '/fiscal?seccion=modelo100', keywords: ['100', 'renta'] },
    { label: t('nav.documentos'), href: '/gestoria/documentos', keywords: ['documento', 'archivo', 'pdf'] },
    { label: t('commandPalette.asistenteIA'), href: '/ai', keywords: ['ia', 'asistente', 'chat', 'claude'] },
    { label: t('nav.conversiones'), href: '/conversiones', keywords: ['convertir', 'divisa', 'moneda'] },
    { label: t('nav.ajustes'), href: '/ajustes', keywords: ['configuracion', 'ajustes', 'settings'] },
    { label: t('benchmarking.titulo'), href: '/herramientas/benchmarking', keywords: ['benchmark', 'comparar'] },
    { label: t('primerTrimestre.titulo'), href: '/herramientas/primer-trimestre', keywords: ['trimestre', 'primera vez'] },
    { label: t('nav.escanearTicket'), href: '/herramientas/escanear-ticket', keywords: ['escanear', 'ticket', 'foto'] },
  ]
}

const ICONOS: Record<SearchResult['tipo'], React.ReactNode> = {
  factura: <Receipt className="h-4 w-4" aria-hidden="true" />,
  propiedad: <Home className="h-4 w-4" aria-hidden="true" />,
  nomina: <Users className="h-4 w-4" aria-hidden="true" />,
  pagina: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
  ia: <Sparkles className="h-4 w-4" aria-hidden="true" />,
}

/** Fila "preguntar a la IA": siempre la primera cuando hay texto (#z2) */
function resultadoIA(t: (clave: string) => string, q: string): SearchResult {
  return {
    id: 'ia',
    titulo: t('commandPalette.preguntarIATitulo').replace('{q}', `"${q}"`),
    subtitulo: t('commandPalette.preguntarIASubtitulo'),
    href: '#ia',
    tipo: 'ia',
  }
}

const RECENT_KEY = 'mg-recent-searches'

function getRecentSearches(): string[] {
  if (typeof window === 'undefined') return []
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
  } catch {
    return []
  }
}

function saveRecentSearch(query: string) {
  if (typeof window === 'undefined' || !query.trim()) return
  const recent = getRecentSearches().filter(r => r !== query)
  recent.unshift(query)
  localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, 5)))
}

function clearRecentSearches() {
  if (typeof window === 'undefined') return
  localStorage.removeItem(RECENT_KEY)
}

interface GlobalSearchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function GlobalSearchDialog({ open, onOpenChange }: GlobalSearchDialogProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const { t } = useLanguage()

  useEffect(() => {
    if (open) {
      setRecentSearches(getRecentSearches())
      setQuery('')
      setResults([])
      setSelectedIndex(0)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [open])

  const search = useCallback(async (q: string) => {
    if (q.length < 2) {
      setResults([])
      return
    }
    setLoading(true)
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    // La opción de preguntar a la IA va SIEMPRE la primera (#z2)
    const itemIA = resultadoIA(t, q)
    if (!user) {
      // Sin sesión solo se puede ofrecer preguntar a la IA (el chat avisa)
      setResults([itemIA])
      setSelectedIndex(0)
      setLoading(false)
      return
    }

    // Escapar comodines ILIKE (\ % _) y neutralizar metacaracteres de
    // PostgREST (, ( )) que reescribirían la estructura del .or(...)
    const terminoSeguro = `%${q.replace(/[\\%_]/g, '\\$&').replace(/[,()]/g, ' ').trim()}%`
    const [facturas, propiedades, nominas] = await Promise.all([
      supabase
        .from('facturas')
        .select('id, numero, emisorReceptor, nifContraparte')
        .eq('perfilId', user.id)
        .or(
          `numero.ilike.${terminoSeguro},emisorReceptor.ilike.${terminoSeguro},nifContraparte.ilike.${terminoSeguro}`
        )
        .limit(5),
      supabase
        .from('propiedades_alquiler')
        .select('id, direccion, inquilinoNombre')
        .eq('perfilId', user.id)
        .or(`direccion.ilike.${terminoSeguro},inquilinoNombre.ilike.${terminoSeguro}`)
        .limit(5),
      supabase
        .from('nominas')
        .select('id, empleada, mes, anyo')
        .eq('perfilId', user.id)
        .ilike('empleada', terminoSeguro)
        .limit(5),
    ])

    const items: SearchResult[] = []

    // Pages match
    const lowerQ = q.toLowerCase()
    for (const page of paginas(t)) {
      if (
        page.label.toLowerCase().includes(lowerQ) ||
        page.keywords.some(k => k.includes(lowerQ))
      ) {
        items.push({
          id: `page-${page.href}`,
          titulo: page.label,
          subtitulo: page.href,
          href: page.href,
          tipo: 'pagina',
        })
      }
    }

    // DB results
    for (const f of facturas.data ?? [])
      items.push({
        id: f.id,
        titulo: t('commandPalette.facturaNumero').replace('{numero}', f.numero),
        subtitulo: f.emisorReceptor,
        href: `/gestoria/facturas/${f.id}`,
        tipo: 'factura',
      })
    for (const p of propiedades.data ?? [])
      items.push({
        id: p.id,
        titulo: p.direccion,
        subtitulo: p.inquilinoNombre ?? t('commandPalette.sinInquilino'),
        href: '/alquiler',
        tipo: 'propiedad',
      })
    for (const n of nominas.data ?? [])
      items.push({
        id: n.id,
        titulo: n.empleada,
        subtitulo: `${n.mes}/${n.anyo}`,
        href: '/nominas',
        tipo: 'nomina',
      })

    setResults([itemIA, ...items])
    setSelectedIndex(0)
    setLoading(false)
  }, [t])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (query) void search(query)
    }, 300)
    return () => clearTimeout(timer)
  }, [query, search])

  function seleccionar(r: SearchResult) {
    saveRecentSearch(query)
    if (r.tipo === 'ia') {
      // #z2: se lanza el evento y el widget flotante se abre y responde
      preguntarAlAsistente(query)
      onOpenChange(false)
      return
    }
    router.push(r.href)
    onOpenChange(false)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex(i => Math.min(i + 1, results.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex(i => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && results[selectedIndex]) {
      seleccionar(results[selectedIndex])
    } else if (e.key === 'Escape') {
      onOpenChange(false)
    }
  }

  function navigateTo(href: string) {
    if (query.trim()) saveRecentSearch(query)
    router.push(href)
    onOpenChange(false)
  }

  const groupedResults = results.reduce(
    (acc, r) => {
      const typeLabel =
        r.tipo === 'pagina'
          ? t('commandPalette.grupoPaginas')
          : r.tipo === 'factura'
            ? t('commandPalette.grupoFacturas')
            : r.tipo === 'propiedad'
              ? t('commandPalette.grupoPropiedades')
              : r.tipo === 'ia'
                ? t('commandPalette.grupoAsistente')
                : t('commandPalette.grupoNominas')
      if (!acc[typeLabel]) acc[typeLabel] = []
      acc[typeLabel].push(r)
      return acc
    },
    {} as Record<string, SearchResult[]>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg p-0" aria-label={t('commandPalette.busquedaGlobal')}>
        <div className="flex items-center border-b px-4">
          <Search className="h-4 w-4 text-muted-foreground mr-2" aria-hidden="true" />
          <Input
            ref={inputRef}
            placeholder={t('commandPalette.placeholderBusqueda')}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            className="border-0 focus-visible:ring-0 focus-visible:ring-offset-0 h-12"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-2">
          {loading && (
            <p className="text-sm text-muted-foreground text-center py-4">
              {t('commandPalette.buscando')}
            </p>
          )}

          {/* Recent searches */}
          {!loading && query.length < 2 && recentSearches.length > 0 && (
            <div className="mb-2">
              <div className="flex items-center justify-between px-2 mb-1">
                <p className="text-xs font-medium text-muted-foreground uppercase">
                  {t('commandPalette.recientes')}
                </p>
                <button
                  onClick={() => {
                    clearRecentSearches()
                    setRecentSearches([])
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  {t('commandPalette.limpiar')}
                </button>
              </div>
              {recentSearches.map(r => (
                <button
                  key={r}
                  className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-muted/50"
                  onClick={() => {
                    setQuery(r)
                    void search(r)
                  }}
                >
                  <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <span>{r}</span>
                </button>
              ))}
            </div>
          )}

          {/* Grouped results */}
          {!loading && Object.keys(groupedResults).length > 0 && (
            <>
              {Object.entries(groupedResults).map(([typeLabel, items]) => (
                <div key={typeLabel} className="mb-2">
                  <p className="px-2 mb-1 text-xs font-medium text-muted-foreground uppercase">
                    {typeLabel}
                  </p>
                  {items.map((r, _i) => {
                    const globalIdx = results.indexOf(r)
                    return (
                      <button
                        key={`${r.tipo}-${r.id}`}
                        className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm ${
                          globalIdx === selectedIndex
                            ? 'bg-accent'
                            : 'hover:bg-muted/50'
                        }`}
                        onClick={() => (r.tipo === 'ia' ? seleccionar(r) : navigateTo(r.href))}
                        onMouseEnter={() => setSelectedIndex(globalIdx)}
                      >
                        <span className="text-muted-foreground">
                          {ICONOS[r.tipo]}
                        </span>
                        <div className="flex-1 text-left">
                          <p className="font-medium">{r.titulo}</p>
                          <p className="text-xs text-muted-foreground">
                            {r.subtitulo}
                          </p>
                        </div>
                        <ArrowRight
                          className="h-3 w-3 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </button>
                    )
                  })}
                </div>
              ))}
            </>
          )}

          {!loading && query.length >= 2 && results.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-4">
              {t('commandPalette.sinResultados')} &quot;{query}&quot;
            </p>
          )}

          {!loading && query.length < 2 && recentSearches.length === 0 && (
            <div className="text-center py-4 text-sm text-muted-foreground">
              <p>{t('commandPalette.escribeBuscar')}</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
