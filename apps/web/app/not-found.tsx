'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { SearchX } from 'lucide-react'
import { useLanguage } from '@/contexts/language-context'

export default function NotFound() {
  const { t } = useLanguage()
  return (
    <div className="flex items-center justify-center min-h-screen">
      <Card className="mx-auto max-w-md">
        <CardContent className="flex flex-col items-center gap-4 p-6 text-center">
          <SearchX className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-xl font-semibold">{t('notFound.titulo')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('notFound.descripcion')}
          </p>
          <Link href="/">
            <Button>{t('auth.volver')}</Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
