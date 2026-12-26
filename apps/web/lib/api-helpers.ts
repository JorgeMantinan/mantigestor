import { createServerClient } from '@supabase/ssr'
import { type NextRequest, NextResponse } from 'next/server'
import { registrarErrorServidor } from '@/lib/errores'

export async function getAuthenticatedUser(req: NextRequest) {
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get: (name: string) => req.cookies.get(name)?.value,
        set: () => {},
        remove: () => {},
      },
    }
  )
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

export async function getSupabaseServer(req: NextRequest) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get: (name: string) => req.cookies.get(name)?.value,
        set: () => {},
        remove: () => {},
      },
    }
  )
}

export function unauthorized() {
  return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
}

export function notFound(mensaje = 'No encontrado') {
  return NextResponse.json({ error: mensaje }, { status: 404 })
}

export function badRequest(error: unknown) {
  const mensaje = typeof error === 'string'
    ? error
    : error instanceof Error ? error.message : 'Solicitud inválida'
  return NextResponse.json({ error: mensaje }, { status: 400 })
}

export function serverError(error: unknown) {
  // Cuerpo JSON vacío o corto (`await req.json()` sobre un POST sin cuerpo):
  // es un error del CLIENTE, no del servidor →400 y ni se registra en el
  // panel (ahí solo interesan los fallos reales). Sin esto, cada prueba con
  // el cuerpo mal formado colgaba un500 ficticio en `app_errores`.
  if (error instanceof SyntaxError && /json/i.test(error.message)) {
    return NextResponse.json({ error: 'Cuerpo JSON inválido' }, { status: 400 })
  }
  // Solo message: los PostgrestError traen `details` con valores de fila
  // (emails, NIFs) que no deben acabar en los logs de Vercel
  const mensaje = error && typeof error === 'object' && 'message' in error
    ? String((error as { message: unknown }).message)
    : String(error)
  console.error(mensaje)
  // Se registra también en `app_errores` para el panel del admin (#z1)
  registrarErrorServidor(mensaje)
  return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
}
