'use client'

import { useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import type { DatosFiscales } from './types'
import { useLanguage } from '@/contexts/language-context'

export function PanelMinimos({ datos, comunidad }: { datos: DatosFiscales; comunidad: string }) {
  const { t } = useLanguage()
  const minimosFiltrados = useMemo(
    () => datos.minimos.filter(m => m.territorio === 'Estatal' || m.territorio === comunidad),
    [datos.minimos, comunidad]
  )

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('panelMinimos.titulo').replace('{year}', String(datos.taxYear))}</CardTitle>
          <CardDescription>
            {t('panelMinimos.descripcion').replace('{comunidad}', comunidad)}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {minimosFiltrados.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('panelMinimos.sinMinimos')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b">
                  <th className="py-1 font-normal">{t('panelMinimos.cabConcepto')}</th>
                  <th className="py-1 font-normal text-right">{t('panelMinimos.cabImporte')}</th>
                  <th className="py-1 font-normal">{t('panelMinimos.cabNotas')}</th>
                </tr>
              </thead>
              <tbody>
                {minimosFiltrados.map((m, i) => (
                  <tr key={`${m.territorio}-${m.concepto}-${i}`} className="border-b last:border-0 align-top">
                    <td className="py-1.5 pr-3">
                      {m.concepto}
                      {m.territorio !== 'Estatal' && (
                        <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs">{m.territorio}</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-right whitespace-nowrap">
                      {m.importeEur.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                    </td>
                    <td className="py-1.5 text-xs text-muted-foreground">{m.notas ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('panelMinimos.tituloReducciones').replace('{year}', String(datos.taxYear))}</CardTitle>
          <CardDescription>{t('panelMinimos.descripcionReducciones')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {datos.reducciones.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('panelMinimos.sinReducciones')}</p>
          ) : (
            datos.reducciones.map((r, i) => (
              <details key={i} className="rounded-md border p-3" open={i === 0}>
                <summary className="cursor-pointer text-sm font-medium">{r.concepto}</summary>
                <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                  {r.formulaTexto && <p>{r.formulaTexto}</p>}
                  {r.condiciones && <p><span className="font-medium text-foreground">{t('panelMinimos.condiciones')}</span> {r.condiciones}</p>}
                  {r.notas && <p className="text-xs">{r.notas}</p>}
                </div>
              </details>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
