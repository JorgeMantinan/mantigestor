import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo, esSoloLectura } from '@/lib/resolve-perfil-activo'
import { ImportSchema, COLUMNAS_PERMITIDAS } from '@/lib/configuracion'

/**
 * Exportar / importar la CONFIGURACIÓN del perfil (#u): para mover el
 * entorno (o tener copia) sin tocar identidad, suscripción ni facturas.
 *
 * · GET  → JSON con perfil fiscal, moneda/idioma, notas de pie, cuentas
 *          bancarias, preferencias del asistente y preferencias de aviso.
 * · POST → aplica ese JSON al perfil activo (solo columnas permitidas:
 *          NUNCA id, userId, email ni nada de suscripción).
 * Los esquemas viven en lib/configuracion.ts (puro y testeable).
 */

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

/** GET → exporta la configuración del perfil activo */
export async function GET(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 10, windowMs: 60 * 1000 })
    if (!success) return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId } = await resolvePerfilActivo(req)
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const supabase = supabaseDeReq(req)
    const [perfilRes, prefsRes] = await Promise.all([
      supabase.from('perfiles')
        .select(COLUMNAS_PERMITIDAS.join(', '))
        .eq('id', perfilId)
        .maybeSingle(),
      supabase.from('preferencias_notificaciones')
        .select('canal, categoria, diasAntelacion, activo')
        .eq('perfilId', perfilId)
        .limit(50),
    ])
    if (perfilRes.error) throw perfilRes.error

    return Response.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      datos: {
        perfil: perfilRes.data ?? {},
        preferenciasNotificaciones: prefsRes.data ?? [],
      },
    })
  } catch (error) {
    return serverError(error)
  }
}

/** POST → importa una configuración exportada (solo columnas permitidas) */
export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 5, windowMs: 60 * 1000 })
    if (!success) return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId, rol } = await resolvePerfilActivo(req)
    if (esSoloLectura(rol)) {
      return NextResponse.json({ error: 'El perfil está en modo solo lectura' }, { status: 403 })
    }
    if (!perfilId) return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })

    const body: unknown = await req.json()
    const parsed = ImportSchema.safeParse(body)
    if (!parsed.success) return badRequest(parsed.error.flatten().fieldErrors)

    const supabase = supabaseDeReq(req)

    //1. Perfil: SOLO las columnas permitidas (el schema ya excluye identidad)
    const cambios: Record<string, unknown> = {}
    for (const clave of COLUMNAS_PERMITIDAS) {
      const valor = parsed.data.datos.perfil?.[clave as keyof typeof parsed.data.datos.perfil]
      if (valor !== undefined) cambios[clave] = valor
    }

    if (Object.keys(cambios).length > 0) {
      const { error } = await supabase
        .from('perfiles')
        .update({ ...cambios, updatedAt: new Date().toISOString() })
        .eq('id', perfilId)
      if (error) throw error
    }

    //2. Preferencias de aviso: se reemplazan por las importadas
    let preferencias = 0
    if (parsed.data.datos.preferenciasNotificaciones) {
      const { error: errDel } = await supabase
        .from('preferencias_notificaciones')
        .delete()
        .eq('perfilId', perfilId)
      if (errDel) throw errDel

      const inserts = parsed.data.datos.preferenciasNotificaciones.map(p => ({
        id: crypto.randomUUID(),
        perfilId,
        canal: p.canal,
        categoria: p.categoria,
        diasAntelacion: p.diasAntelacion,
        activo: p.activo,
      }))
      if (inserts.length > 0) {
        const { error: errIns } = await supabase
          .from('preferencias_notificaciones')
          .insert(inserts)
        if (errIns) throw errIns
        preferencias = inserts.length
      }
    }

    return Response.json({
      ok: true,
      camposActualizados: Object.keys(cambios),
      preferencias,
    })
  } catch (error) {
    return serverError(error)
  }
}
