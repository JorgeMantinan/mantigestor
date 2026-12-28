import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { es } from '../lib/i18n/es.ts'

const ROOT = process.cwd()
const SKIP_DIRS = new Set(['ui', 'node_modules', '.next'])

function walk(dir: string, out: string[]): void {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(p, out)
    } else if (/\.tsx?$/.test(e.name)) out.push(p)
  }
}

const files: string[] = []
for (const d of ['app', 'components', 'hooks', 'contexts']) walk(join(ROOT, d), files)

const paquete = es as unknown as Record<string, Record<string, unknown>>
const faltan = new Map<string, string[]>()

for (const f of files) {
  const src = readFileSync(f, 'utf8')
  const re = /\bt\(\s*['"]([A-Za-z0-9_.]+)['"]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    const path = m[1] ?? ''
    const partes = path.split('.')
    const grupo = partes[0] ?? ''
    const clave = partes[1] ?? ''
    const bloque = paquete[grupo]
    const ok = Boolean(bloque && clave in bloque)
    if (!ok) {
      const rel = relative(ROOT, f).replace(/\\/g, '/')
      const arr = faltan.get(rel) ?? []
      if (!arr.includes(path)) arr.push(path)
      faltan.set(rel, arr)
    }
  }
}

console.log('Archivos con claves inexistentes:', faltan.size)
for (const [f, ks] of [...faltan.entries()].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`- ${f}: ${ks.join(', ')}`)
}
