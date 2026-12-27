'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Receipt,
  Calculator,
  Users,
  FileText,
  Camera,
  Home,
  Check,
  ChevronDown,
  Star,
} from 'lucide-react'
import { useLanguage } from '@/contexts/language-context'

// Los textos visibles viven en i18n (bloque `landing`): este componente es de
// cliente porque el idioma del usuario está en localStorage (useLanguage).
// El `nonce` y el JSON-LD se quedan en app/page.tsx (server-only).
const FEATURES = [
  { icon: Receipt, titulo: 'feature1Titulo', desc: 'feature1Desc' },
  { icon: Calculator, titulo: 'feature2Titulo', desc: 'feature2Desc' },
  { icon: Users, titulo: 'feature3Titulo', desc: 'feature3Desc' },
  { icon: Home, titulo: 'feature4Titulo', desc: 'feature4Desc' },
  { icon: FileText, titulo: 'feature5Titulo', desc: 'feature5Desc' },
  { icon: Camera, titulo: 'feature6Titulo', desc: 'feature6Desc' },
]

const PRICING = [
  {
    nombre: 'planBasicoNombre',
    precio: 'planBasicoPrecio',
    descripcion: 'planBasicoDesc',
    features: [
      'planBasicoF1',
      'planBasicoF2',
      'planBasicoF3',
      'planBasicoF4',
      'planBasicoF5',
    ],
    cta: 'planBasicoCta',
    href: '/register',
    popular: false,
  },
  {
    nombre: 'planProNombre',
    precio: 'planProPrecio',
    descripcion: 'planProDesc',
    features: [
      'planProF1',
      'planProF2',
      'planProF3',
      'planProF4',
      'planProF5',
      'planProF6',
      'planProF7',
    ],
    cta: 'planProCta',
    href: '/register',
    popular: true,
  },
]

const TESTIMONIALS = [
  {
    name: 'María García',
    rol: 'testi1Rol',
    text: 'testi1Texto',
    rating: 5,
  },
  {
    name: 'Carlos López',
    rol: 'testi2Rol',
    text: 'testi2Texto',
    rating: 5,
  },
  {
    name: 'Ana Martínez',
    rol: 'testi3Rol',
    text: 'testi3Texto',
    rating: 5,
  },
]

const FAQS = [
  { q: 'faq1Pregunta', a: 'faq1Respuesta' },
  { q: 'faq2Pregunta', a: 'faq2Respuesta' },
  { q: 'faq3Pregunta', a: 'faq3Respuesta' },
  { q: 'faq4Pregunta', a: 'faq4Respuesta' },
  { q: 'faq5Pregunta', a: 'faq5Respuesta' },
]

export function LandingContenido({ autenticado }: { autenticado: boolean }) {
  const { t } = useLanguage()

  return (
    <>
      <header className="border-b">
        <div className="container flex h-16 items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary">
              <span className="text-sm font-bold text-primary-foreground">M</span>
            </div>
            <span className="text-xl font-heading font-semibold">
              MantiGestor
            </span>
          </div>
          <nav className="flex items-center gap-4">
            {autenticado ? (
              <Link href="/dashboard">
                <Button>{t('landing.irDashboard')}</Button>
              </Link>
            ) : (
              <>
                <Link href="/demo">
                  <Button variant="ghost">{t('landing.probarDemo')}</Button>
                </Link>
                <Link href="/login">
                  <Button variant="ghost">{t('landing.iniciarSesion')}</Button>
                </Link>
                <Link href="/register">
                  <Button>{t('landing.crearCuenta')}</Button>
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden py-24 sm:py-32">
          <div className="absolute inset-0 bg-gradient-to-b from-primary/5 to-transparent" />
          <div className="container relative text-center">
            <div className="mx-auto max-w-3xl">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border bg-muted/50 px-4 py-1.5 text-sm text-muted-foreground animate-fade-in">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                {t('landing.heroDisponible')}
              </div>
              <h1
                className="text-5xl font-heading font-bold tracking-tight sm:text-6xl lg:text-7xl animate-slide-up"
              >
                {t('landing.heroTitulo')}{' '}
                <span className="text-primary">{t('landing.heroTituloResalta')}</span>
              </h1>
              <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground animate-slide-up-delayed">
                {t('landing.heroSubtitulo')}
              </p>
              <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row animate-fade-in-delayed">
                {autenticado ? (
                  <Link href="/dashboard">
                    <Button size="lg" className="text-base px-8">
                      {t('landing.irDashboard')}
                    </Button>
                  </Link>
                ) : (
                  <>
                    <Link href="/register">
                      <Button size="lg" className="text-base px-8">
                        {t('landing.empiezaGratis')}
                      </Button>
                    </Link>
                    <Link href="/demo">
                      <Button variant="outline" size="lg" className="text-base px-8">
                        {t('landing.probarDemo')}
                      </Button>
                    </Link>
                    <Link href="/precios">
                      <Button variant="outline" size="lg" className="text-base px-8">
                        {t('landing.verPrecios')}
                      </Button>
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section className="container py-24">
          <div className="mx-auto max-w-2xl text-center mb-16">
            <h2 className="text-3xl font-heading font-bold tracking-tight sm:text-4xl">
              {t('landing.featuresTitulo')}
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              {t('landing.featuresSubtitulo')}
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <Card
                key={feature.titulo}
                className="group hover:shadow-lg transition-all duration-300 hover:-translate-y-1"
              >
                <CardHeader>
                  <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                    <feature.icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-xl">
                    {t(`landing.${feature.titulo}`)}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-muted-foreground">
                    {t(`landing.${feature.desc}`)}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Pricing */}
        <section className="container py-24 bg-muted/30">
          <div className="mx-auto max-w-2xl text-center mb-16">
            <h2 className="text-3xl font-heading font-bold tracking-tight sm:text-4xl">
              {t('landing.pricingTitulo')}
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              {t('landing.pricingSubtitulo')}
            </p>
          </div>
          <div className="mx-auto grid max-w-4xl gap-8 md:grid-cols-2">
            {PRICING.map((plan) => (
              <Card
                key={plan.nombre}
                className={`relative ${
                  plan.popular
                    ? 'border-primary shadow-lg ring-2 ring-primary'
                    : ''
                }`}
              >
                {plan.popular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="rounded-full bg-primary px-4 py-1 text-xs font-semibold text-primary-foreground">
                      {t('landing.masPopular')}
                    </span>
                  </div>
                )}
                <CardHeader className="text-center">
                  <CardTitle className="text-xl">
                    {t(`landing.${plan.nombre}`)}
                  </CardTitle>
                  <div className="mt-2">
                    <span className="text-4xl font-heading font-bold">
                      {t(`landing.${plan.precio}`)}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {t(`landing.${plan.descripcion}`)}
                  </p>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-3">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-center gap-2 text-sm">
                        <Check
                          className="h-4 w-4 text-primary shrink-0"
                          aria-hidden="true"
                        />
                        {t(`landing.${f}`)}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-6">
                    <Button
                      className="w-full"
                      variant={plan.popular ? 'default' : 'outline'}
                      asChild
                    >
                      <Link href={plan.href}>{t(`landing.${plan.cta}`)}</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Testimonials */}
        <section className="container py-24">
          <div className="mx-auto max-w-2xl text-center mb-16">
            <h2 className="text-3xl font-heading font-bold tracking-tight sm:text-4xl">
              {t('landing.testiTitulo')}
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              {t('landing.testiSubtitulo')}
            </p>
          </div>
          <div className="mx-auto grid max-w-5xl gap-8 md:grid-cols-3">
            {TESTIMONIALS.map((testimonial) => (
              <Card key={testimonial.name} className="flex flex-col">
                <CardContent className="flex-1 pt-6">
                  <div className="mb-3 flex gap-0.5">
                    {Array.from({ length: testimonial.rating }).map((_, i) => (
                      <Star
                        key={i}
                        className="h-4 w-4 fill-primary text-primary"
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  <p className="text-sm text-muted-foreground mb-4">
                    &ldquo;{t(`landing.${testimonial.text}`)}&rdquo;
                  </p>
                </CardContent>
                <div className="border-t px-6 py-4">
                  <p className="font-medium text-sm">{testimonial.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {t(`landing.${testimonial.rol}`)}
                  </p>
                </div>
              </Card>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="container py-24">
          <div className="mx-auto max-w-2xl text-center mb-16">
            <h2 className="text-3xl font-heading font-bold tracking-tight sm:text-4xl">
              {t('landing.faqTitulo')}
            </h2>
          </div>
          <div className="mx-auto max-w-3xl space-y-4">
            {FAQS.map((faq, i) => (
              <details
                key={i}
                className="group rounded-lg border bg-card p-4 [&_summary]:cursor-pointer"
              >
                <summary className="flex items-center justify-between font-medium text-sm">
                  {t(`landing.${faq.q}`)}
                  <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-3 text-sm text-muted-foreground">
                  {t(`landing.${faq.a}`)}
                </p>
              </details>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="container py-24 text-center">
          <div className="mx-auto max-w-2xl">
            <h2 className="text-3xl font-heading font-bold tracking-tight sm:text-4xl">
              {t('landing.ctaTitulo')}
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              {t('landing.ctaSubtitulo')}
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
              {autenticado ? (
                <Link href="/dashboard">
                  <Button size="lg" className="text-base px-8">
                    {t('landing.irDashboard')}
                  </Button>
                </Link>
              ) : (
                <>
                  <Link href="/register">
                    <Button size="lg" className="text-base px-8">
                      {t('landing.empiezaGratis')}
                    </Button>
                  </Link>
                  <Link href="/precios">
                    <Button variant="outline" size="lg" className="text-base px-8">
                      {t('landing.verPrecios')}
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t py-8">
        <div className="container text-center text-sm text-muted-foreground">
          &copy; {new Date().getFullYear()} MantiGestor.{' '}
          {t('precios.todosDerechosReservados')}
        </div>
      </footer>
    </>
  )
}
