import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { createServerClient } from '@/lib/supabase/server'
import { LandingContenido } from '@/components/landing/landing-contenido'

// El contenido visible (hero, features, planes, testimonios, FAQ, CTA y footer)
// vive en components/landing/landing-contenido.tsx ('use client') porque el
// idioma del usuario está en localStorage y este componente es de servidor.
// Aquí solo queda lo server-only: sesión, nonce de la CSP, metadata y JSON-LD.
export const metadata: Metadata = {
  title: {
    absolute: 'MantiGestor - Gestión inteligente para autónomos con IA',
  },
  description:
    'Software con IA para autónomos en España: facturas escaneadas con IA, IVA e IRPF automáticos, nóminas, alquileres y más de 30 modelos fiscales. Plan Básico gratis y prueba PRO de 30 días.',
  keywords: [
    'software autónomos España',
    'programa facturación autónomos',
    'gestión IVA IRPF online',
    'modelo 303 autónomos',
    'nóminas y retenciones',
    'gestoría online con IA',
    'control facturas gastos',
    'MantiGestor',
  ],
  openGraph: {
    title: 'MantiGestor - Gestión inteligente para autónomos con IA',
    description:
      'Fotografía facturas, controla tu IVA e IRPF y prepara la declaración de la renta. Todo en un solo lugar, con inteligencia artificial.',
    siteName: 'MantiGestor',
    locale: 'es_ES',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'MantiGestor - Gestión inteligente para autónomos con IA',
    description:
      'Facturas con IA, IVA e IRPF automáticos y más de 30 modelos fiscales para autónomos en España.',
  },
  alternates: { canonical: '/' },
  robots: { index: true, follow: true },
}

const JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'MantiGestor',
  applicationCategory: 'BusinessApplication',
  applicationSubCategory: 'Gestión fiscal y contable para autónomos',
  operatingSystem: 'Web',
  inLanguage: 'es-ES',
  description:
    'MantiGestor es un software con inteligencia artificial para autónomos españoles: facturas, IVA, IRPF, modelos fiscales, nóminas, alquileres y documentos en un solo lugar.',
  featureList: [
    'Facturas con escaneo por IA',
    'Control de IVA e IRPF',
    'Más de 30 modelos fiscales',
    'Nóminas y retenciones',
    'Gestión de alquileres',
    'Backup de documentos',
  ],
  offers: [
    {
      '@type': 'Offer',
      name: 'Básico',
      price: '0',
      priceCurrency: 'EUR',
      description: 'Plan gratuito para autónomos que empiezan',
    },
    {
      '@type': 'Offer',
      name: 'PRO',
      price: '15',
      priceCurrency: 'EUR',
      description: 'Plan PRO con 30 días de prueba incluida',
    },
  ],
}

export default async function LandingPage() {
  const supabase = createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  // Nonce de la CSP (generado en middleware): sin él, el navegador bloquearía
  // este script inline en producción (sin 'unsafe-inline' en script-src)
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <div className="flex min-h-screen flex-col">
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
      />
      <LandingContenido autenticado={Boolean(user)} />
    </div>
  )
}
