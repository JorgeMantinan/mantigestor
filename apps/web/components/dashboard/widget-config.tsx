'use client'

import { useState, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Settings, Eye, EyeOff, GripVertical } from 'lucide-react'
import { useLanguage } from '@/contexts/language-context'

interface WidgetConfig {
  id: string
  /** Sufijo de la clave i18n `widgetConfig.<clave>` (no es un texto visible) */
  clave: string
  visible: boolean
}

const WIDGETS_PREDETERMINADOS: Omit<WidgetConfig, 'visible'>[] = [
  { id: 'sparklines', clave: 'sparklines' },
  { id: 'chart-ingresos', clave: 'graficaIngresosGastos' },
  { id: 'chart-cashflow', clave: 'flujoDeCaja' },
  { id: 'chart-evolucion', clave: 'evolucionMensual' },
  { id: 'chart-iva', clave: 'ivaTrimestral' },
  { id: 'chart-alquiler', clave: 'alquiler' },
  { id: 'chart-categorias', clave: 'categoriasGasto' },
  { id: 'chart-presupuesto', clave: 'presupuestoVsReal' },
  { id: 'chart-comparativa', clave: 'comparativaMensual' },
  { id: 'chart-interanual', clave: 'interanual' },
  { id: 'chart-prediccion', clave: 'prediccion' },
  { id: 'chart-gastos-categoria', clave: 'gastosPorCategoria' },
  { id: 'chart-waterfall', clave: 'cascadaIngresosGastos' },
  { id: 'calendario', clave: 'calendarioFiscal' },
  { id: 'actividad', clave: 'actividadReciente' },
  { id: 'ultimas-facturas', clave: 'ultimasFacturas' },
  { id: 'alertas-iva', clave: 'alertasIva' },
  { id: 'comparativa-sector', clave: 'comparativaSector' },
  { id: 'heatmap', clave: 'mapaDeIngresos' },
  { id: 'top-gastos', clave: 'topGastos' },
  { id: 'prediccion', clave: 'prediccionGastos' },
  { id: 'cobro', clave: 'ratioDeCobro' },
  { id: 'benchmarking', clave: 'benchmarkingIa' },
  { id: 'alertas-inteligentes', clave: 'alertasInteligentes' },
  { id: 'exportar', clave: 'exportacionRapida' },
  { id: 'score-fiscal', clave: 'scoreFiscal' },
  { id: 'forecasting', clave: 'prediccionIa' },
  { id: 'clientes', clave: 'analisisDeClientes' },
  { id: 'comparativa-anual', clave: 'comparativaInteranual' },
  { id: 'alertas-cobro', clave: 'alertasDeCobro' },
]

const STORAGE_KEY = 'dashboard-widgets'

export function useWidgetConfig() {
  const [widgets, setWidgets] = useState<WidgetConfig[]>(() => {
    if (typeof window === 'undefined') return WIDGETS_PREDETERMINADOS.map(w => ({ ...w, visible: true }))
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as WidgetConfig[]
        // Merge with defaults to handle new widgets
        return WIDGETS_PREDETERMINADOS.map(w => {
          const found = parsed.find(p => p.id === w.id)
          return { ...w, visible: found?.visible ?? true }
        })
      }
    } catch { /* ignore */ }
    return WIDGETS_PREDETERMINADOS.map(w => ({ ...w, visible: true }))
  })

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(widgets))
  }, [widgets])

  const toggleWidget = useCallback((id: string) => {
    setWidgets(prev => prev.map(w => w.id === id ? { ...w, visible: !w.visible } : w))
  }, [])

  const resetWidgets = useCallback(() => {
    setWidgets(WIDGETS_PREDETERMINADOS.map(w => ({ ...w, visible: true })))
  }, [])

  const isVisible = useCallback((id: string) => {
    return widgets.find(w => w.id === id)?.visible ?? true
  }, [widgets])

  return { widgets, toggleWidget, resetWidgets, isVisible }
}

export function WidgetCustomizer({ widgets, onToggle, onReset }: {
  widgets: WidgetConfig[]
  onToggle: (id: string) => void
  onReset: () => void
}) {
  const { t } = useLanguage()
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Settings className="h-4 w-4" /> {t('widgetConfig.titulo')}
          </CardTitle>
          <Button variant="ghost" size="sm" onClick={onReset}>{t('widgetConfig.restablecer')}</Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-1">
          {widgets.map(w => (
            <button
              key={w.id}
              onClick={() => onToggle(w.id)}
              className="flex items-center gap-2 w-full px-2 py-1.5 rounded text-sm hover:bg-muted transition-colors"
            >
              <GripVertical className="h-3 w-3 text-muted-foreground" />
              <span className="flex-1 text-left">{t(`widgetConfig.${w.clave}`)}</span>
              {w.visible ? (
                <Eye className="h-3.5 w-3.5 text-green-600" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
              )}
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
