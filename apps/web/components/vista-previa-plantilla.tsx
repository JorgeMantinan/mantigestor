'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Eye } from 'lucide-react'
import { NOMBRES_PLANTILLAS, type PlantillaFactura } from '@/lib/factura-cliente-pdf'
import { useLanguage } from '@/contexts/language-context'

interface VistaPreviaPlantillaProps {
  numero: string
  emisorReceptor: string
  nifContraparte: string | null
  fechaEmision: string
  baseImponible: number
  iva: number
  total: number
  tipo: string
  empresaNombre?: string
  empresaDireccion?: string
  empresaNif?: string
  notas?: string | null
  descuentoPorcentaje?: number
  logoBase64?: string
}

function formatEuro(cents: number): string {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100)
}

function PlantillaPreview({ plantilla, datos }: { plantilla: PlantillaFactura; datos: VistaPreviaPlantillaProps }) {
  const { t } = useLanguage()
  const esGasto = datos.tipo === 'gasto'
  const titulo = esGasto ? t('vistaPrevia.facturaRecibida') : t('vistaPrevia.facturaEmitida')
  const etiquetaContraparte = esGasto ? t('vistaPrevia.proveedor') : t('vistaPrevia.cliente')
  const etiquetaLinea = esGasto ? t('vistaPrevia.gasto') : t('vistaPrevia.servicio')
  const empresa = datos.empresaNombre || 'Mi Empresa S.L.'
  const direccion = datos.empresaDireccion || 'Calle Ejemplo 123, Madrid'
  const nifEmpresa = datos.empresaNif || 'B00000000'

  if (plantilla === 'moderno') {
    return (
      <div className="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-950 dark:to-emerald-950 p-4 rounded-lg">
        <div className="bg-white dark:bg-gray-900 rounded-xl p-4 shadow-sm">
          <div className="flex justify-between items-center border-b-2 border-emerald-500 pb-3 mb-3">
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element -- preview de contenido de usuario (data:/blob) sin dimensiones fijas */}
              {datos.logoBase64 && <img src={datos.logoBase64} alt="Logo" className="h-10 w-auto mb-1 object-contain" />}
              <h3 className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{titulo}</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">{t('vistaPrevia.numero')} {datos.numero}</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{empresa}</p>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">{nifEmpresa}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 mb-3">
            <div className="bg-green-50 dark:bg-green-950/50 border-l-4 border-emerald-500 p-2 rounded-r">
              <p className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase">{etiquetaContraparte}</p>
              <p className="text-xs font-semibold dark:text-gray-100">{datos.emisorReceptor}</p>
            </div>
            <div className="bg-green-50 dark:bg-green-950/50 border-l-4 border-emerald-500 p-2 rounded-r">
              <p className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase">{t('vistaPrevia.fecha')}</p>
              <p className="text-xs font-semibold dark:text-gray-100">{new Date(datos.fechaEmision).toLocaleDateString('es-ES')}</p>
            </div>
          </div>
          <div className="bg-emerald-500 text-white rounded-lg p-2 flex justify-between items-center">
            <span className="text-xs font-semibold">{t('vistaPrevia.totalMayus')}</span>
            <span className="text-lg font-bold">{formatEuro(datos.total)}</span>
          </div>
        </div>
      </div>
    )
  }

  if (plantilla === 'minimalista') {
    return (
      <div className="bg-white dark:bg-gray-900 p-6 rounded-lg border dark:border-gray-700">
        <div className="mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- preview de contenido de usuario (data:/blob) sin dimensiones fijas */}
          {datos.logoBase64 && <img src={datos.logoBase64} alt="Logo" className="h-10 w-auto mb-2 object-contain" />}
          <h3 className="text-2xl font-light tracking-widest uppercase dark:text-gray-100">{titulo}</h3>
          <div className="flex justify-between mt-1">
            <p className="text-xs text-gray-400">{t('vistaPrevia.numero')} {datos.numero}</p>
            <p className="text-xs text-gray-400">{new Date(datos.fechaEmision).toLocaleDateString('es-ES')}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-8 mb-6">
          <div>
            <p className="text-[8px] text-gray-400 uppercase tracking-widest mb-1">{etiquetaContraparte}</p>
            <p className="text-sm font-semibold dark:text-gray-100">{datos.emisorReceptor}</p>
          </div>
          <div>
            <p className="text-[8px] text-gray-400 uppercase tracking-widest mb-1">{t('vistaPrevia.de')}</p>
            <p className="text-sm font-semibold dark:text-gray-100">{empresa}</p>
            <p className="text-[10px] text-gray-500">{nifEmpresa}</p>
          </div>
        </div>
        <div className="text-right mb-6">
          <p className="text-[8px] text-gray-400 uppercase tracking-widest">{t('vistaPrevia.totalAPagar')}</p>
          <p className="text-3xl font-light dark:text-gray-100">{formatEuro(datos.total)}</p>
        </div>
        <div className="text-center text-[8px] text-gray-300 dark:text-gray-600 tracking-widest">{empresa.toUpperCase()}</div>
      </div>
    )
  }

  // Clásico
  return (
    <div className="bg-white dark:bg-gray-900 p-4 rounded-lg border dark:border-gray-700">
      <div className="flex justify-between items-start mb-4">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- preview de contenido de usuario (data:/blob) sin dimensiones fijas */}
          {datos.logoBase64 && <img src={datos.logoBase64} alt="Logo" className="h-10 w-auto mb-1 object-contain" />}
          <h3 className="text-lg font-bold dark:text-gray-100">{titulo}</h3>
          <p className="text-xs text-gray-500">{t('vistaPrevia.numero')} {datos.numero}</p>
        </div>
        <div className="text-right">
          <p className="text-sm font-bold dark:text-gray-100">{empresa}</p>
          <p className="text-[10px] text-gray-500">{direccion}</p>
          <p className="text-[10px] text-gray-500">NIF: {nifEmpresa}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="bg-gray-50 dark:bg-gray-800 rounded p-2">
          <p className="text-[9px] font-semibold text-gray-500 dark:text-gray-400 uppercase">{etiquetaContraparte}</p>
          <p className="text-xs font-semibold dark:text-gray-100">{datos.emisorReceptor}</p>
          {datos.nifContraparte && <p className="text-[10px] text-gray-500">NIF: {datos.nifContraparte}</p>}
        </div>
        <div className="bg-gray-50 dark:bg-gray-800 rounded p-2">
          <p className="text-[9px] font-semibold text-gray-500 dark:text-gray-400 uppercase">{t('vistaPrevia.fecha')}</p>
          <p className="text-xs font-semibold dark:text-gray-100">{new Date(datos.fechaEmision).toLocaleDateString('es-ES')}</p>
        </div>
      </div>
      <table className="w-full text-xs mb-3">
        <thead>
          <tr className="bg-gray-900 dark:bg-gray-700 text-white">
            <th className="p-2 text-left">{t('vistaPrevia.concepto')}</th>
            <th className="p-2 text-right">{t('vistaPrevia.base')}</th>
            <th className="p-2 text-right">{t('vistaPrevia.iva')}</th>
            <th className="p-2 text-right">{t('vistaPrevia.total')}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b dark:border-gray-700">
            <td className="p-2 dark:text-gray-100">{etiquetaLinea}</td>
            <td className="p-2 text-right dark:text-gray-100">{formatEuro(datos.baseImponible)}</td>
            <td className="p-2 text-right dark:text-gray-100">{datos.iva}%</td>
            <td className="p-2 text-right font-semibold dark:text-gray-100">{formatEuro(datos.total)}</td>
          </tr>
        </tbody>
      </table>
      <div className="bg-gray-100 dark:bg-gray-800 p-2 rounded flex justify-between font-bold text-sm">
        <span className="dark:text-gray-100">{t('vistaPrevia.total')}</span>
        <span className="dark:text-gray-100">{formatEuro(datos.total)}</span>
      </div>
    </div>
  )
}

export function VistaPreviaPlantilla({ datos }: { datos: VistaPreviaPlantillaProps }) {
  const { t } = useLanguage()
  const [plantilla, setPlantilla] = useState<PlantillaFactura>('clasico')

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Eye className="mr-1 h-3 w-3" /> {t('vistaPrevia.boton')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('vistaPrevia.titulo')}</DialogTitle>
        </DialogHeader>
        <div className="flex gap-2 mb-4">
          {(Object.entries(NOMBRES_PLANTILLAS) as Array<[PlantillaFactura, string]>).map(([k, v]) => (
            <Button
              key={k}
              variant={plantilla === k ? 'default' : 'outline'}
              size="sm"
              onClick={() => setPlantilla(k)}
            >
              {v}
            </Button>
          ))}
        </div>
        <PlantillaPreview plantilla={plantilla} datos={datos} />
      </DialogContent>
    </Dialog>
  )
}
