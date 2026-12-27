'use client'

import { Suspense, useState, useCallback, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useLanguage } from '@/contexts/language-context'

function ResetPasswordForm() {
  const { t } = useLanguage()
  const [password, setPassword] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [exito, setExito] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [verificando, setVerificando] = useState(true)
  const router = useRouter()
  const searchParams = useSearchParams()

  const getSupabase = useCallback(() => createClient(), [])

  useEffect(() => {
    const init = async () => {
      const code = searchParams.get('code')
      const supabase = getSupabase()

      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code)
        if (exchangeError) {
          setError(exchangeError.message)
          setVerificando(false)
          return
        }
      }

      const { data, error: userError } = await supabase.auth.getUser()
      if (userError || !data.user) {
        router.push('/login?error=sesion_expirada')
        return
      }

      setVerificando(false)
    }

    init()
  }, [getSupabase, router, searchParams])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setCargando(true)
    setError(null)

    if (password.length < 6) {
      setError(t('resetPassword.errorLongitud'))
      setCargando(false)
      return
    }

    if (password !== confirmar) {
      setError(t('register.errorCoincidencia'))
      setCargando(false)
      return
    }

    const { error: updateError } = await getSupabase().auth.updateUser({ password })

    if (updateError) {
      setError(updateError.message)
      setCargando(false)
      return
    }

    setExito(true)
    setCargando(false)
  }

  if (verificando) {
    return (
      <Card className="w-full max-w-md">
        <CardContent className="pt-6 text-center text-muted-foreground">
          {t('resetPassword.verificandoSesion')}
        </CardContent>
      </Card>
    )
  }

  if (exito) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-primary">
            <span className="text-xl font-bold text-primary-foreground">M</span>
          </div>
          <CardTitle className="text-2xl">{t('resetPassword.tituloActualizada')}</CardTitle>
          <CardDescription>
            {t('resetPassword.descActualizada')}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-center">
          <Link href="/login">
            <Button className="w-full">{t('auth.login')}</Button>
          </Link>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-primary">
          <span className="text-xl font-bold text-primary-foreground">M</span>
        </div>
        <CardTitle className="text-2xl">{t('resetPassword.tituloNueva')}</CardTitle>
        <CardDescription>
          {t('resetPassword.descNueva')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="password">{t('resetPassword.tituloNueva')}</Label>
            <Input
              id="password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmar">{t('auth.confirmarContrasena')}</Label>
            <Input
              id="confirmar"
              type="password"
              placeholder="••••••••"
              value={confirmar}
              onChange={(e) => setConfirmar(e.target.value)}
              required
            />
          </div>

          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}

          <Button type="submit" className="w-full" disabled={cargando}>
            {cargando ? t('common.guardando') : t('resetPassword.restablecerContrasena')}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

export default function ResetPasswordPage() {
  const { t } = useLanguage()
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Suspense
        fallback={
          <Card className="w-full max-w-md">
            <CardContent className="pt-6 text-center text-muted-foreground">
              {t('common.loading')}
            </CardContent>
          </Card>
        }
      >
        <ResetPasswordForm />
      </Suspense>
    </div>
  )
}
