'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { trozosConRutas, textoSinSugerencias } from '@/lib/guia-app'

/**
 * Texto de una respuesta del asistente con las rutas reales de la app
 * convertidas en enlaces clickeables (/gestoria/facturas/nueva → enlace).
 * Oculta además la línea "SUGERENCIAS:" final: esos chips los pinta el
 * chat a partir del campo `sugerencias` de la respuesta.
 */
export function TextoConRutas({ texto }: { texto: string }) {
  const visible = useMemo(() => textoSinSugerencias(texto), [texto])
  const trozos = useMemo(() => trozosConRutas(visible), [visible])

  return (
    <>
      {trozos.map((trozo, i) =>
        trozo.ruta ? (
          <Link
            key={i}
            href={trozo.ruta}
            className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
          >
            {trozo.texto}
          </Link>
        ) : (
          <span key={i}>{trozo.texto}</span>
        )
      )}
    </>
  )
}
