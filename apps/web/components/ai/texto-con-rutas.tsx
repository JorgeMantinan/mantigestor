'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { trozosConRutas } from '@/lib/guia-app'

/**
 * Texto de una respuesta del asistente con las rutas reales de la app
 * convertidas en enlaces clickeables (/gestoria/facturas/nueva → enlace).
 */
export function TextoConRutas({ texto }: { texto: string }) {
  const trozos = useMemo(() => trozosConRutas(texto), [texto])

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
