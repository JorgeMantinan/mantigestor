import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { extraerTextoImagen, parseTextoTicket, esLecturaPocoFiable, extraerDatosConIA, hayIADisponible } from '@/lib/ocr'
import { pagaPrimeroPermitido, pagaPrimeroSolicitado } from '@/lib/ia'
import { getAuthenticatedUser } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'
import { tienePlanPro } from '@/lib/suscripcion-pro'

/**
 * POST /api/ocr-image
 * Body: { image: string (base64 data URL), mediaType: string }
 * OCR tradicional con Tesseract.js (sin IA): devuelve OcrResult con los campos
 * que haya podido extraer (los no encontrados quedan en null y se corrigen en
 * la vista previa). Si el OCR no consigue ningún importe y el usuario tiene
 * Plan Pro, se reintenta con la cadena de proveedores IA_* (lib/ia.ts).
 */

// Con IA: Tesseract (~3 s) + hasta2 intentos de IA de45 s → margen para no
// cortar a mitad de una respuesta larga (los modelos razonadores son lentos).
export const maxDuration = 120

const TIPOS_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const TAMANO_MAXIMO_BYTES = 5 * 1024 * 1024

export async function POST(request: NextRequest) {
  try {
    const { success } = await rateLimitByIp(request)
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }

    const user = await getAuthenticatedUser(request)
    if (!user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    const { image, mediaType } = await request.json()

    if (!image || typeof image !== 'string') {
      return NextResponse.json({ error: 'No se proporcionó imagen' }, { status: 400 })
    }

    const mimeRaw: unknown = mediaType ?? (image.match(/data:(.*?);/)?.[1] ?? 'image/jpeg')
    const mime = typeof mimeRaw === 'string' && (TIPOS_PERMITIDOS as readonly string[]).includes(mimeRaw)
      ? mimeRaw
      : null
    if (!mime) {
      return NextResponse.json(
        { error: 'Formato no soportado. Usa JPG, PNG, WebP o GIF' },
        { status: 400 }
      )
    }

    const partes = image.split(',')
    const base64Data = partes.length > 1 ? partes[1] : image
    if (!base64Data) {
      return NextResponse.json({ error: 'Imagen inválida' }, { status: 400 })
    }
    if (base64Data.length > TAMANO_MAXIMO_BYTES * (4 / 3)) {
      return NextResponse.json(
        { error: 'La imagen supera el tamaño máximo de 5MB' },
        { status: 413 }
      )
    }

    const dataUrl = `data:${mime};base64,${base64Data}`
    const texto = await extraerTextoImagen(dataUrl)
    let result = parseTextoTicket(texto, 'gasto')
    let fuente: 'ocr' | 'ia' = 'ocr'

    // Mix IA + librería: si el OCR no consigue ni base ni total (foto borrosa,
    // ticket térmico…) y el perfil tiene Plan Pro con la clave de Anthropic,
    // se reintenta una vez con Claude. Si falla, se queda la lectura del OCR.
    if (esLecturaPocoFiable(result) && hayIADisponible()) {
      const { perfilId } = await resolvePerfilActivo(request)
      if (perfilId) {
        const supabase = createServerClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          { cookies: { get: (n: string) => request.cookies.get(n)?.value, set: () => {}, remove: () => {} } }
        )
        if (await tienePlanPro(supabase, perfilId, user.id)) {
          // "opencode #1": solo para los correos autorizados (env), y siempre
          // revalidado en servidor (la cabecera la pone el cliente).
          const pagaPrimero = pagaPrimeroSolicitado(request) && pagaPrimeroPermitido(user.email)
          const conIA = await extraerDatosConIA(dataUrl, { pagaPrimero })
          if (conIA && !esLecturaPocoFiable(conIA)) {
            result = conIA
            fuente = 'ia'
          }
        }
      }
    }

    return NextResponse.json({ ...result, fuente })
  } catch (error) {
    console.error('OCR image error:', error)
    return NextResponse.json(
      { error: 'Error al procesar la imagen' },
      { status: 500 }
    )
  }
}
