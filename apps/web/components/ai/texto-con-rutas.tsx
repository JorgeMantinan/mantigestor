'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { trozosConRutas, textoSinSugerencias } from '@/lib/guia-app'
import { textoPlano } from '@/lib/texto-llano'

/**
 * Texto de una respuesta del asistente con las rutas reales de la app
 * convertidas en enlaces clickeables (/gestoria/facturas/nueva → enlace).
 * Oculta además la línea "SUGERENCIAS:" final: esos chips los pinta el
 * chat a partir del campo `sugerencias` de la respuesta, y limpia el
 * Markdown (**, #, enlaces) que se vería como texto literal (#z5).
 */
export function TextoConRutas({ texto }: { texto: string }) {
  const visible = useMemo(() => textoPlano(textoSinSugerencias(texto)), [texto])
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
