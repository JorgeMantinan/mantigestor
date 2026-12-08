// Diagnóstico: pasa el OCR real (tesseract + parser) por TODAS las imágenes de
// una carpeta y muestra el texto y los datos extraídos. Para validar el escáner
// con tickets reales antes de tocar la app.
// Uso: pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx apps/web/scripts/ocr-carpeta.ts <carpeta>
import fs from 'node:fs'
import path from 'node:path'
import { extraerTextoImagen, parseTextoTicket } from '../lib/ocr'

const CARPETA = process.argv[2]
if (!CARPETA) {
  console.error('Uso: tsx apps/web/scripts/ocr-carpeta.ts <carpeta con imágenes>')
  process.exit(1)
}
const carpeta: string = CARPETA

const EXTENSIONES = ['.jpg', '.jpeg', '.png', '.webp', '.gif']

async function main() {
  const ficheros = fs.readdirSync(carpeta)
    .filter(f => EXTENSIONES.includes(path.extname(f).toLowerCase()))
    .sort()

  if (ficheros.length === 0) {
    console.log(`No hay imágenes en ${carpeta}`)
    return
  }

  for (const fichero of ficheros) {
    const ruta = path.join(carpeta, fichero)
    const bytes = fs.readFileSync(ruta)
    const mime = path.extname(ruta).toLowerCase() === '.png' ? 'image/png'
      : path.extname(ruta).toLowerCase() === '.webp' ? 'image/webp' : 'image/jpeg'
    const dataUrl = `data:${mime};base64,${bytes.toString('base64')}`

    console.log(`\n${'='.repeat(70)}`)
    console.log(`📷 ${fichero} (${Math.round(bytes.length / 1024)} KB)`)
    console.log('='.repeat(70))

    const t0 = Date.now()
    try {
      const texto = await extraerTextoImagen(dataUrl)
      const ms = Date.now() - t0
      const r = parseTextoTicket(texto, 'gasto')

      console.log(`⏱ OCR: ${ms} ms · texto: ${texto.replace(/\s/g, '').length} caracteres`)
      console.log('--- TEXTO OCR (primeras25 líneas) ---')
      console.log(texto.split(/\r?\n/).filter(Boolean).slice(0, 25).join('\n'))
      console.log('--- DATOS PARSEADOS ---')
      console.log(JSON.stringify(r, null, 2))
    } catch (e) {
      console.log(`❌ ERROR tras ${Date.now() - t0} ms:`, e instanceof Error ? e.message : e)
    }
  }
}

main()
  .then(() => process.exit(0)) // el worker de tesseract mantiene el proceso vivo
  .catch(e => { console.error('ERROR:', e); process.exit(1) })
