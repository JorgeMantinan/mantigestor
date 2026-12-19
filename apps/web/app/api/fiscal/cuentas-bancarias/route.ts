import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { z } from 'zod'
import { getAuthenticatedUser, unauthorized, serverError, badRequest } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo, esSoloLectura } from '@/lib/resolve-perfil-activo'
import { leerCuentasPropias } from '@/lib/cuentas-bancarias'
import { normalizarCuenta } from '@mantigestor/utils'

const CuentaSchema = z.object({
  iban: z.string().min(6, 'IBAN o cuenta requerido').max(40),
  nombre: z.string().max(60).optional(),
})
// Se permite la lista vacía (borrar todas las cuentas)
const GuardarSchema = z.object({ cuentas: z.array(CuentaSchema).max(20) })

function supabaseDeReq(req: NextRequest) {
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

export async function GET(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req)
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId } = await resolvePerfilActivo(req)
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const supabase = supabaseDeReq(req)
    const cuentas = await leerCuentasPropias(supabase, perfilId)
    return Response.json({ data: cuentas })
  } catch (error) {
    return serverError(error)
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 10, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const body: unknown = await req.json()
    const parsed = GuardarSchema.safeParse(body)
    if (!parsed.success) return badRequest(parsed.error.flatten().fieldErrors)

    const { perfilId, esPropio, rol } = await resolvePerfilActivo(req)
    if (esSoloLectura(rol)) {
      return NextResponse.json({ error: 'El perfil está en modo solo lectura' }, { status: 403 })
    }
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    // Normaliza (sin espacios) y quita duplicados por IBAN
    const cuentas = parsed.data.cuentas.map(c => ({
      iban: normalizarCuenta(c.iban),
      ...(c.nombre ? { nombre: c.nombre.trim().slice(0, 60) } : {}),
    })).filter(c => c.iban.length >= 6)
    const sinDuplicados = cuentas.filter((c, i) => cuentas.findIndex(o => o.iban === c.iban) === i)

    const supabase = supabaseDeReq(req)
    const serializado = sinDuplicados.length > 0 ? JSON.stringify(sinDuplicados) : null

    const existente = await supabase
      .from('perfiles')
      .select('id')
      .eq('id', perfilId)
      .maybeSingle()

    if (existente.data) {
      const { error } = await supabase
        .from('perfiles')
        .update({ cuentasBancarias: serializado, updatedAt: new Date().toISOString() })
        .eq('id', perfilId)
      if (error) throw new Error('No se pudieron guardar las cuentas')
    } else if (esPropio) {
      // Convención RLS de perfiles: la fila propia lleva id = perfilId
      const ahora = new Date().toISOString()
      const { error } = await supabase.from('perfiles').insert({
        id: perfilId,
        userId: user.id,
        email: user.email ?? '',
        cuentasBancarias: serializado,
        createdAt: ahora,
        updatedAt: ahora,
      })
      if (error) throw new Error('No se pudieron guardar las cuentas')
    } else {
      return badRequest('El perfil gestionado no existe')
    }

    return Response.json({ data: sinDuplicados })
  } catch (error) {
    return serverError(error)
  }
}
