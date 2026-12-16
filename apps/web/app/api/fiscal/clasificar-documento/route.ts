import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getAuthenticatedUser, unauthorized, badRequest, serverError } from '@/lib/api-helpers'
import { rateLimitByIp } from '@/lib/rate-limit-ip'
import { resolvePerfilActivo } from '@/lib/resolve-perfil-activo'
import { esUrlStorageSegura, extraerTextoPdfBuffer } from '@/lib/ocr'
import { pedirIA, hayIADisponible, pagaPrimeroPermitido, pagaPrimeroSolicitado } from '@/lib/ia'
import { firmarUrlAdmin, carpetaDeUrlStorage } from '@/lib/storage-server'

interface ClasificacionResultado {
  tipo: 'nomina' | 'factura' | 'alquiler' | 'extracto_banco' | 'otro'
  confianza: number
  campos: Record<string, string | number | null>
  resumen: string
}

async function clasificarDocumento(pdfUrl: string, opciones?: { pagaPrimero?: boolean }): Promise<ClasificacionResultado> {
  const response = await fetch(pdfUrl)
  if (!response.ok) throw new Error('No se pudo descargar el documento')
  const buffer = Buffer.from(await response.arrayBuffer())

  // El PDF se manda como TEXTO (pdf-parse) y no como "document": así funciona
  // con cualquier proveedor de la cadena IA_*, no solo con quien acepta PDFs.
  const textoDocumento = await extraerTextoPdfBuffer(buffer)
  if (textoDocumento.replace(/\s/g, '').length < 20) {
    throw new Error('El PDF no tiene capa de texto (parece escaneado): no se puede clasificar sin OCR')
  }

  const generada = await pedirIA({
    sistema: `Analiza este documento fiscal y clasifícalo en UNA de estas categorías:
- nomina: nómina, recibo de salario, certificado de retenciones
- factura: factura emitida o recibida, albarán
- alquiler: contrato de alquiler, recibo de alquiler,Liquidación de alquiler
- extracto_banco: extracto bancario, movimiento bancario, resumen de cuenta
- otro: cualquier otro tipo de documento

Responde SOLO con JSON válido (sin markdown) con esta estructura:
{
  "tipo": "nomina|factura|alquiler|extracto_banco|otro",
  "confianza": 0.0-1.0,
  "campos": {
    // Para nómina: salario bruto, retencionIrpf, cuotaSeguridadSocial, neto
    // Para factura: numero, emisorReceptor, baseImponible, iva, total
    // Para alquiler: inquilino, importeMensual, fianza
    // Para extracto: banco, periodo, saldoInicial, saldoFinal
    // Rellenar solo los campos que apliquen y sean legibles
  },
  "resumen": "Descripción breve del documento en una línea"
}`,
    mensajes: [{
      rol: 'user',
      contenido: `TEXTO DEL DOCUMENTO (primeros 12.000 caracteres):\n${textoDocumento.slice(0, 12000)}`,
    }],
    maxTokens: 3000,
    sesion: 'mantigestor-clasificar',
  }, opciones)

  if (!generada) throw new Error('No hay ningún proveedor de IA configurado (variables IA_*)')

  const jsonMatch = generada.texto.match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw new Error('Respuesta IA sin JSON válido')

  return JSON.parse(jsonMatch[0]) as ClasificacionResultado
}

export async function POST(req: NextRequest) {
  try {
    const { success } = await rateLimitByIp(req, { maxRequests: 10, windowMs: 60 * 1000 })
    if (!success) {
      return NextResponse.json({ error: 'Demasiadas peticiones. Intenta de nuevo en un minuto.' }, { status: 429 })
    }

    const user = await getAuthenticatedUser(req)
    if (!user) return unauthorized()

    const { perfilId } = await resolvePerfilActivo(req)

    // Check PRO subscription
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { get: (n: string) => req.cookies.get(n)?.value, set: () => {}, remove: () => {} } }
    )
    const { data: sub } = await supabase
      .from('suscripciones')
      .select('tier, estado')
      .eq('perfilId', perfilId)
      .in('estado', ['active', 'trialing'])
      .order('currentPeriodStart', { ascending: false })
      .limit(1)
      .single()

    if (!sub || sub.tier !== 'PRO') {
      return NextResponse.json(
        { error: 'La clasificación de documentos requiere Plan Pro', requierePro: true },
        { status: 403 }
      )
    }

    if (!hayIADisponible()) {
      return NextResponse.json({ error: 'API de IA no configurada' }, { status: 503 })
    }

    const { pdfUrl } = await req.json()
    if (!pdfUrl || typeof pdfUrl !== 'string') {
      return badRequest('pdfUrl requerido')
    }
    if (!esUrlStorageSegura(pdfUrl)) {
      return badRequest('URL de documento no permitida')
    }
    // El documento debe vivir en la carpeta del perfil activo (bucket privado)
    if (carpetaDeUrlStorage(pdfUrl) !== perfilId) {
      return badRequest('URL de documento no permitida')
    }

    // "opencode #1": cabecera del botón + lista de correos autorizados en env
    const pagaPrimero = pagaPrimeroSolicitado(req) && pagaPrimeroPermitido(user.email)
    const resultado = await clasificarDocumento(await firmarUrlAdmin(pdfUrl), { pagaPrimero })
    return NextResponse.json(resultado)
  } catch (error) {
    return serverError(error)
  }
}
