import { sugerirModelos } from '@mantigestor/utils'

export interface ModeloSugeridoOcr {
  modelo: string
  razon: string
}

export interface OcrResult {
  numero: string | null
  emisorReceptor: string | null
  nifContraparte: string | null
  fechaEmision: string | null
  baseImponible: number | null
  iva: number | null
  total: number | null
  /** Importe que el cliente pagó de verdad, si el ticket lo indica aparte (p.ej. con descuentos) */
  importePagado?: number | null
  /** Desglose de artículos detectado: ORIENTATIVO, el OCR puede fallar */
  lineas?: LineaTicket[]
  tipo: 'ingreso' | 'gasto' | null
  categoriaGasto: string | null
  modelosSugeridos: ModeloSugeridoOcr[]
}

export interface LineaTicket {
  cantidad: number | null
  descripcion: string
  importe: number | null
}

/**
 * Solo se permiten URLs del storage de Supabase del propio proyecto (anti-SSRF).
 */
export function esUrlStorageSegura(url: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return false
  try {
    const u = new URL(url)
    const b = new URL(base)
    return u.origin === b.origin && u.pathname.startsWith('/storage/v1/object/')
  } catch {
    return false
  }
}

// ─────────────────────────────────────────────────────────────
// OCR sin IA: Tesseract.js (imágenes) y pdf-parse (PDF), con
// parser heurístico en español para tickets y facturas.
// ─────────────────────────────────────────────────────────────

let workerPromise: Promise<import('tesseract.js').Worker> | null = null

/** Si el worker se cuelga (p.ej. en un build empaquetado), no queremos un504
 *  de Vercel sino un error controlado, y hay que poder recrearlo. */
const TIMEOUT_OCR_MS = 45_000

async function conTimeout<T>(operacion: Promise<T>, ms: number, mensaje: string): Promise<T> {
  let temporizador: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      operacion,
      new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(() => rechazar(new Error(mensaje)), ms)
      }),
    ])
  } finally {
    if (temporizador) clearTimeout(temporizador)
  }
}

async function obtenerWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js')
      // Worker en español reutilizado entre invocaciones (calentamiento del lambda)
      return createWorker('spa')
    })()
    workerPromise.catch(() => {
      workerPromise = null // si falla (p.ej. red), se reintenta en la siguiente llamada
    })
  }
  return workerPromise
}

/** Extrae texto de una imagen (data URL o base64) con OCR tradicional. */
export async function extraerTextoImagen(imagen: string): Promise<string> {
  try {
    return await conTimeout(reconocerTexto(imagen), TIMEOUT_OCR_MS,
      'El OCR ha tardado demasiado. Prueba con una imagen más pequeña o vuelve a intentarlo.')
  } catch (e) {
    workerPromise = null // si se cuelga o falla, el siguiente intento recrea el worker
    throw e
  }
}

async function reconocerTexto(imagen: string): Promise<string> {
  const worker = await obtenerWorker()
  const base64 = imagen.startsWith('data:') ? (imagen.split(',')[1] ?? '') : imagen
  const bruto = Buffer.from(base64, 'base64')

  // Variantes de lectura: normal, escalada (tickets pequeños) y escalada con
  // segmentación de bloque único (psm6). Se elige la que MEJOR dato extrae,
  // no la que tiene más texto: a veces escalar empeora el encabezado.
  const sinEscalar = await preprocesarImagen(bruto, false)
  const escalada = await preprocesarImagen(bruto, true)
  const variantes: { buffer: Buffer; opciones: Record<string, string> }[] = [
    { buffer: sinEscalar, opciones: {} },
    { buffer: escalada, opciones: {} },
    { buffer: escalada, opciones: { tessedit_pageseg_mode: '6' } },
  ]

  let mejorTexto = ''
  let mejorPuntuacion = -1

  for (const variante of variantes) {
    try {
      const { data } = await worker.recognize(variante.buffer, variante.opciones, { text: true })
      const texto = data.text ?? ''
      const puntuacion = puntuarOCR(texto)
      if (puntuacion > mejorPuntuacion) {
        mejorTexto = texto
        mejorPuntuacion = puntuacion
      }
      if (mejorPuntuacion >= UMBRAL_OCR_BUENO) break // suficiente: no gastamos más tiempo
    } catch {
      // variante siguiente
    }
  }

  return mejorTexto
}

/** Puntuación de calidad: texto legible + los campos que de verdad interesan. */
function puntuarOCR(texto: string): number {
  const importes = (texto.match(/\d+[.,]\d{2}\b/g) ?? []).length
  const palabras = (texto.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{3,}/g) ?? []).length
  let puntuacion = importes * 3 + palabras

  const r = parseTextoTicket(texto, 'gasto')
  if (r.total !== null) puntuacion += 20
  if (r.fechaEmision) puntuacion += 15
  if (r.nifContraparte) puntuacion += 10

  const emisor = r.emisorReceptor ?? ''
  const letras = (emisor.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) ?? []).length
  const simbolos = (emisor.match(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s]/g) ?? []).length
  if (letras >= 5 && simbolos <= letras) puntuacion += 15

  return puntuacion
}

/** Con este puntaje el OCR se da por bueno y se deja de intentar. */
const UMBRAL_OCR_BUENO = 75

/** Grises + normalización de contraste + enfoque; opcionalmente escalada. */
async function preprocesarImagen(bruto: Buffer, escalar: boolean): Promise<Buffer> {
  try {
    const sharp = (await import('sharp')).default
    const pipeline = sharp(bruto)
    // Tesseract rinde a ~300 dpi: una captura de253px o un ticket pequeño
    // se escala hacia arriba antes de leer (lanczos conserva los bordes)
    if (escalar) {
      pipeline.resize({ width: 1600, kernel: 'lanczos3', fit: 'inside' })
    }
    return await pipeline.grayscale().normalise().sharpen().png().toBuffer()
  } catch {
    return bruto // si sharp falla, OCR sobre la original
  }
}

/** Extrae texto de un PDF (almacenado en Supabase Storage) sin IA. */
export async function extraerTextoPdf(pdfUrl: string): Promise<string> {
  if (!esUrlStorageSegura(pdfUrl)) {
    throw new Error('URL de documento no permitida')
  }
  const res = await fetch(pdfUrl)
  if (!res.ok) throw new Error('No se pudo descargar el documento')
  const buffer = Buffer.from(await res.arrayBuffer())
  const { PDFParse } = await import('pdf-parse')
  const parser = new PDFParse({ data: new Uint8Array(buffer) })
  try {
    const result = await parser.getText()
    return result?.text ?? ''
  } finally {
    await parser.destroy().catch(() => undefined)
  }
}

// ── Parser heurístico (es) ──

/** Importes en formato español (1.234,56) o inglés (1,234.56) */
function aEuro(texto: string): number | null {
  const limpio = texto.replace(/[^\d.,-]/g, '')
  if (!limpio) return null
  let normal = limpio
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(limpio)) normal = limpio.replace(/\./g, '').replace(',', '.')
  else normal = limpio.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')
  const n = parseFloat(normal)
  return Number.isFinite(n) && n >= 0 ? n : null
}

const MESES_TEXTO: Record<string, number> = {
  // español
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9,
  oct: 10, nov: 11, dic: 12,
  // inglés (los compartidos —feb, mar, jun…— ya están arriba)
  jan: 1, apr: 4, aug: 8, dec: 12,
}

function validarFecha(anio: number, mes: number, dia: number): string | null {
  if (anio < 100) anio += 2000
  if (dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12 && anio >= 2000 && anio <= 2100) {
    return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
  }
  return null
}

/**
 * Fecha de una línea de ticket: ISO (2026-06-19), numérica (19/06/2026) o con
 * mes en texto ("FECHA:19 JUN202614:15"). El orden importa: sin mirar el ISO
 * antes, "2026-01-19" se leería como el día26.
 */
function fechaDeLinea(linea: string): string | null {
  const iso = linea.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)
  if (iso) return validarFecha(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  // Mes en texto: no se exige límite final porque el OCR pega año y hora
  const textoMes = linea.match(/(\d{1,2})[\s/.-]+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{3,4})\.?[\s/.-]+(\d{2,4})/)
  if (textoMes) {
    const mes = MESES_TEXTO[(textoMes[2] ?? '').toLowerCase()]
    const fecha = mes ? validarFecha(Number(textoMes[3]), mes, Number(textoMes[1])) : null
    if (fecha) return fecha
  }

  const numerica = linea.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b/)
  if (numerica) return validarFecha(Number(numerica[3]), Number(numerica[2]), Number(numerica[1]))

  return null
}

// ── Importes "fiables" ──────────────────────────────────────────────
// El OCR inventa cifras si se le deja: por eso solo aceptamos números que
// parecen importes de verdad y que son ÚNICOS en su línea. Ante la duda,
// null (el usuario corrige) antes que una cifra falsa en datos fiscales.

/** El OCR pierde la coma decimal ("24 50" → "24.50"). */
function normalizarImportes(linea: string): string {
  return linea.replace(/(\d)\s+(\d{2})(?!\d)/g, '$1.$2')
}

/**
 * Importes de una línea con decimales válidos (exactamente2;1-2 si
 * `admiteUnDecimal` para precios de artículos). Rechaza concatenaciones
 * ambiguas como "29,113,57" (total + cuota pegados) y magnitudes tipo
 * "0,154 kg" (3 decimales).
 */
function importesDeLinea(linea: string, admiteUnDecimal = false): number[] {
  const normalizada = normalizarImportes(linea)
  const dec = admiteUnDecimal ? '{1,2}' : '{2}'
  const valido = new RegExp(`^\\d{1,3}(?:\\.\\d{3})*,\\d${dec}$|^\\d+(?:[.,]\\d${dec})$`)
  const runs = normalizada.match(/[\d.,]+/g) ?? []
  const importes: number[] = []
  for (const run of runs) {
    const limpio = run.replace(/^[.,]+|[.,]+$/g, '')
    if (!valido.test(limpio)) continue
    const v = aEuro(limpio)
    if (v !== null) importes.push(v)
  }
  return importes
}

// ── Proveedor ───────────────────────────────────────────────────────

/** Códigos internos del ticket (caja, centro, TPV…): no son el comercio. */
function esLineaInterna(l: string): boolean {
  return /(caja|centro|tpv|turno|folio|hoja|tique|ticket|n[ºo°]\.?r?o?|cajero|cajera|atendid|tel[eé]fono|www\.|http|direcci[oó]n|domicilio|n\.?\s*i\.?\s*f|c\.?\s*i\.?\s*f|\biva\b|subtotal|base\s*imponible)/i.test(l)
}

/** Tokens que delatan ruido del OCR ("b l VD Ue e", "ReeCie", "voRACIO"). */
function esRuidoOCR(l: string): boolean {
  const tokens = l.split(/\s+/)
  const cortos = tokens.filter(t => t.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '').length <= 2)
  if (cortos.length >= 3) return true
  // mayúscula en medio de una palabra = palabra rota
  return tokens.some(t =>
    /[a-záéíóúüñ][A-Z]/.test(t) || /[A-ZÁÉÍÓÚÜÑ][a-záéíóúüñ]+[A-ZÁÉÍÓÚÜÑ]/.test(t)
  )
}

/** Palabra con forma de nombre propio:3+ letras, vocal y mayúscula inicial o todo mayúsculas. */
function palabraNombre(p: string): boolean {
  if (p.length < 3 || !/[aeiouáéíóúüñ]/i.test(p)) return false
  return /^[A-ZÁÉÍÓÚÜÑ]+$/.test(p) || /^[A-ZÁÉÍÓÚÜÑ]/.test(p)
}

/**
 * Comercio emisor: solo las2 primeras líneas (el nombre va arriba), sin cifras,
 * sin códigos internos, sin ruido OCR y con al menos2 palabras con forma de
 * nombre (o razón social S.A./S.L.…). Ante la duda → null: mejor que inventar.
 */
function proveedorDeLineas(lineas: string[]): string | null {
  for (const l of lineas.slice(0, 2)) {
    const limpio = l.replace(/[*#°•|_]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (limpio.length < 4) continue
    // números sueltos (teléfonos, NIF, códigos): "CAJA:016", "+23-33006889-7"
    // pero no dígitos pegados a palabras ("KB8ln-Ehrenfeld" sí es un nombre)
    if (/(^|[\s:;.,|/(-])\d+([\s:;.,|)-]|$)/.test(limpio)) continue
    // acumulación de símbolos = línea rota del OCR ("Ole]; / EEE /")
    if ((limpio.match(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9\s]/g) ?? []).length >= 4) continue
    if (esLineaInterna(limpio)) continue
    if (esRuidoOCR(limpio)) continue

    const palabras = limpio.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ ]/g, ' ').split(/\s+/).filter(Boolean)
    const razonSocial = /\b(S\.?A\.?|S\.?L\.?U?\.?|S\.?L\.?L\.?|C\.?B\.?|S\.?COOP)\b/i.test(limpio)
    const cuentaNombres = palabras.filter(palabraNombre).length
    if (!razonSocial && cuentaNombres < 2) continue

    return limpio
  }
  return null
}

// ── Desglose de artículos (orientativo) ─────────────────────────────

/**
 * Líneas con forma de artículo: "1 x LIBRO DE TEXTO27,50€" o "1 PESCADO5,0".
 * El precio es el último importe legible de la línea.
 */
function articulosDeLineas(lineas: string[]): LineaTicket[] {
  const articulos: LineaTicket[] = []
  for (const l of lineas) {
    const limpio = l.replace(/\s+/g, ' ').trim()

    // El OCR a veces pega ruido delante ("r1 x LIBRO…", "D1 x JUEGO…")
    let candidata = limpio
    if (!/^\d/.test(candidata)) {
      const sinRuido = candidata.replace(/^[^0-9]+/, '')
      if (/^\d+(?:[.,]\d+)?\s+[A-Za-zÁÉÍÓÚÜÑ]/.test(sinRuido)) candidata = sinRuido
    }

    const m = candidata.match(/^(\d+(?:[.,]\d{1,3})?)\s*(?:kg|g|l|uds?|unid|un)?\s*[xX]?\s+(.+)$/)
    if (!m) continue

    let cantidad = Number(m[1]!.replace(',', '.'))
    let resto = m[2]!.trim()
    // "71 x JUEGO…" → la cantidad real es la que va pegada a la "x"
    const conX = resto.match(/^(\d+)\s*[xX]\s+(.+)$/)
    if (conX) {
      cantidad = Number(conX[1])
      resto = conX[2]!.trim()
    }

    // Precio = último importe legible; lo que queda antes es la descripción
    const importes = importesDeLinea(resto, true)
    if (importes.length === 0) continue

    const corte = resto.search(
      /(?:\d{1,3}(?:\.\d{3})*,\d{1,2}|\d+[.,]\d{1,2})\s*(?:€|EUR)?\s*[A-Za-z\s]{0,4}[>›»|]*$/i
    )
    const descripcion = (corte > 0 ? resto.slice(0, corte) : resto)
      .replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9.,()/%]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()

    // Tiene que parecer un producto, no ruido del OCR
    if ((descripcion.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) ?? []).length < 4) continue

    articulos.push({
      cantidad: Number.isFinite(cantidad) && cantidad > 0 ? cantidad : null,
      descripcion,
      importe: importes[importes.length - 1]!,
    })
    if (articulos.length >= 30) break
  }
  return articulos
}

/**
 * Parsea el texto OCR de un ticket/factura y devuelve los datos en euros.
 * Es best-effort: lo que no se encuentre queda en null y el usuario lo
 * corrige en la vista previa.
 */
export function parseTextoTicket(texto: string, tipoPorDefecto: 'ingreso' | 'gasto' = 'gasto'): OcrResult {
  const lineas = texto
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)

  // ── Total: solo de líneas con "total/importe/a pagar" y con UN importe
  //    inequívoco. Si la línea es ambigua o corrupta → null (nunca inventar).
  let total: number | null = null
  const candidatosTotal = lineas.filter(l => /total|importe|a pagar/i.test(l))
  for (const l of candidatosTotal) {
    const importes = importesDeLinea(l)
    if (importes.length !== 1) continue
    const v = importes[0]!
    if (total === null || v > total) total = v
  }

  // ── Base imponible directa (mismo criterio estricto que el total)
  let baseDirecta: number | null = null
  for (const l of lineas) {
    // "Base imponible: ..." o "Base:19.15" (tickets de supermercado)
    if (!/base\s*imponible|base\s*impon|^\s*base\s*[:=]/i.test(l)) continue
    const importes = importesDeLinea(l)
    if (importes.length !== 1) continue
    baseDirecta = importes[0]!
  }

  // ── IVA: porcentaje e importe (importe con el mismo criterio estricto)
  let ivaPorcentaje: number | null = null
  let ivaImporte: number | null = null
  for (const l of lineas) {
    if (!/\biva\b|\bimp\.?\s*valor\s*a[nñ]adido\b/i.test(l)) continue
    const pctMatch = l.match(/(\d{1,2})(?:[.,](\d))?\s*%/)
    const nums = importesDeLinea(l)
    if (pctMatch) {
      const pct = parseFloat(pctMatch[0].replace('%', '').replace(',', '.'))
      if (pct <= 30) ivaPorcentaje = pct
      const otros = nums.filter(n => Math.abs(n - pct) > 0.01)
      if (otros.length > 0 && ivaImporte === null) ivaImporte = Math.max(...otros)
    } else if (nums.length === 1 && ivaImporte === null) {
      ivaImporte = nums[0]!
    }
    if (ivaPorcentaje !== null && ivaImporte !== null) break
  }
  if (ivaPorcentaje !== null && ivaPorcentaje > 30) ivaPorcentaje = null

  // ── Base imponible
  let base: number | null = null
  if (baseDirecta !== null && (total === null || baseDirecta <= total)) {
    base = baseDirecta
    if (total !== null && ivaImporte === null) ivaImporte = Math.round((total - base) * 100) / 100
  } else if (total !== null && ivaImporte !== null && ivaImporte < total) {
    base = Math.round((total - ivaImporte) * 100) / 100
  } else if (total !== null && ivaPorcentaje !== null) {
    base = Math.round((total / (1 + ivaPorcentaje / 100)) * 100) / 100
    if (ivaImporte === null) ivaImporte = Math.round((total - base) * 100) / 100
  }

  // ── Sin porcentaje explícito pero con base y total: se deduce
  //    (p.ej. base19,15 + total19,94 →4,12 % →4 % oficial)
  if (ivaPorcentaje === null && base !== null && total !== null && total > base) {
    const deducido = ((total - base) / base) * 100
    const oficial = [0, 4, 10, 21].find(p => Math.abs(p - deducido) <= 1.5)
    ivaPorcentaje = oficial ?? Math.min(30, Math.round(deducido))
    if (ivaImporte === null) ivaImporte = Math.round((total - base) * 100) / 100
  }

  // ── Fecha (ISO, dd/mm/aaaa, dd-mm-aaaa o con mes en texto: "19 JUN2026")
  let fecha: string | null = null
  for (const l of lineas) {
    fecha = fechaDeLinea(l)
    if (fecha) break
  }

  // ── NIF/CIF
  let nif: string | null = null
  for (const l of lineas) {
    const m = l.match(/\b(?:NIF|C\.?I\.?F\.?|F\.?\s*C\.?I\.?F?\.?)\s*[:.\s-]*([A-Za-z0-9-]{8,10})\b/i)
    const nifCapturado = m?.[1]
    if (nifCapturado) {
      nif = nifCapturado.toUpperCase()
      break
    }
  }

  // ── Número de documento
  let numero: string | null = null
  for (const l of lineas) {
    const m = l.match(/\b(?:factura|n[ºo°]|n[uú]mero|ticket|albar[aá]n|documento)\s*[:ºn.\s-]*([A-Za-z][\w./-]*\d[\w./-]*)/i)
    const numeroCapturado = m?.[1]
    if (numeroCapturado) {
      numero = numeroCapturado
      break
    }
  }

  // ── Proveedor / emisor: solo las2 primeras líneas y si parecen un nombre
  const proveedor = proveedorDeLineas(lineas)

  // ── Importe pagado si el ticket lo indica aparte (descuentos, bonos…)
  let importePagado: number | null = null
  for (const l of lineas) {
    if (!/cantidad pagada|importe pagado|total pagado|a pagar|efectivo|tarjeta|pago\b/i.test(l)) continue
    const importes = importesDeLinea(l)
    if (importes.length !== 1) continue
    importePagado = importes[0]!
    break
  }

  // ── Desglose de artículos (ORIENTATIVO: el OCR puede fallar)
  const articulos = articulosDeLineas(lineas)

  const iva = ivaPorcentaje !== null && [0, 4, 10, 21].includes(ivaPorcentaje) ? ivaPorcentaje : null
  const baseFinal = base !== null ? Math.round(base * 100) / 100 : null
  const totalFinal = total !== null ? Math.round(total * 100) / 100 : null
  const pagadoFinal = importePagado !== null ? Math.round(importePagado * 100) / 100 : null

  const modelos = sugerirModelos({
    tipo: tipoPorDefecto,
    iva: iva,
    baseImponible: baseFinal,
    nifContraparte: nif,
  }).map(m => ({ modelo: m.modelo, razon: m.razon }))

  return {
    numero,
    emisorReceptor: proveedor,
    nifContraparte: nif,
    fechaEmision: fecha,
    baseImponible: baseFinal,
    iva,
    total: totalFinal,
    importePagado: pagadoFinal,
    lineas: articulos,
    tipo: tipoPorDefecto,
    categoriaGasto: null,
    modelosSugeridos: modelos,
  }
}

/** OCR de un PDF de Storage: descarga, extrae texto y parsea (sin IA). */
export async function extractInvoiceData(pdfUrl: string): Promise<OcrResult> {
  const texto = await extraerTextoPdf(pdfUrl)
  return parseTextoTicket(texto)
}
