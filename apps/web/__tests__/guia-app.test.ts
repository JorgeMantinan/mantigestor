import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { SECCIONES_APP, TAREAS_APP, promptSistemaIA, seccionDeRuta, trozosConRutas, nombreProveedor, chipsParaRuta, detectarContexto, extraerSugerencias, textoSinSugerencias } from '@/lib/guia-app'
import { bloqueMemoria } from '@/lib/chat-memoria'

const RUTAS = SECCIONES_APP.map(s => s.ruta)

describe('guia-app — catálogo real para el asistente', () => {
  it('el prompt incluye las rutas principales de la app', () => {
    const p = promptSistemaIA()
    for (const ruta of [
      '/dashboard', '/gestoria/facturas/nueva', '/gestoria/documentos',
      '/fiscal?seccion=modelo303', '/nominas', '/alquiler',
      '/gestoria/importar-extracto', '/herramientas/escanear-ticket',
      '/herramientas/importar-datos', '/conversiones', '/ajustes', '/precios',
    ]) {
      expect(p, ruta).toContain(ruta)
    }
  })

  it('contiene las reglas anti-alucinación', () => {
    const p = promptSistemaIA()
    expect(p).toContain('no existe en MantiGestor')
    expect(p).toContain('NUNCA inventes menús')
    expect(p).toContain('NO menciones guías de usuario')
  })

  it('la tarea de gastos explica que NO existe la sección "Gastos"', () => {
    const tarea = TAREAS_APP.find(t => t.titulo.includes('gasto'))
    expect(tarea).toBeDefined()
    expect(tarea!.como).toContain('NO hay una sección llamada "Gastos"')
    expect(tarea!.como).toContain('/gestoria/facturas/nueva')
    expect(tarea!.como).toContain('/herramientas/escanear-ticket')
    expect(tarea!.como).toContain('Hacienda')
  })

  it('cubre todas las rutas del Sidebar (evita que el catálogo se desincronice)', () => {
    const sidebar = fs.readFileSync(
      path.join(__dirname, '..', 'components', 'layout', 'Sidebar.tsx'),
      'utf8'
    )
    const hrefs = [...sidebar.matchAll(/href: '([^']+)'/g)].map(m => m[1]!.split('?')[0]!)
    expect(hrefs.length).toBeGreaterThan(20) // que el regex ha encontrado la navegación
    for (const href of new Set(hrefs)) {
      expect(RUTAS, `ruta del sidebar sin catalogar: ${href}`).toContain(href)
    }
  })

  it('personaliza el contexto de navegación', () => {
    expect(promptSistemaIA('fiscal')).toContain('"FISCAL"')
    expect(promptSistemaIA('general')).not.toContain('prioriza la información')
  })

  it('seccionDeRuta mapea la ruta del navegador a la sección real', () => {
    expect(seccionDeRuta('/gestoria/facturas/nueva')?.ruta).toBe('/gestoria/facturas/nueva')
    expect(seccionDeRuta('/fiscal?seccion=modelo303')?.ruta).toBe('/fiscal?seccion=modelo303')
    expect(seccionDeRuta('/gestoria/facturas/12345')?.ruta).toBe('/gestoria/facturas')
    expect(seccionDeRuta('/esto-no-existe')).toBeNull()
    expect(seccionDeRuta(undefined)).toBeNull()
  })

  it('el prompt acepta ubicación, datos reales e idioma', () => {
    const p = promptSistemaIA('general', {
      seccion: seccionDeRuta('/nominas'),
      resumen: '- Perfil: autonomo · facturas2026:3 ingresos por1.200 €',
      idioma: 'ca',
    })
    expect(p).toContain('UBICACIÓN ACTUAL DEL USUARIO')
    expect(p).toContain('/nominas')
    expect(p).toContain('DATOS REALES DE SU CUENTA')
    expect(p).toContain('1.200 €')
    expect(p).toContain('català')
    // el español (por defecto) no añade la instrucción de idioma
    expect(promptSistemaIA(undefined, { idioma: 'es' })).not.toContain('Responde siempre en')
  })

  it('trozosConRutas enlaza rutas reales y no fechas ni URLs', () => {
    const trozos = trozosConRutas('Ve a /gestoria/facturas/nueva o a /fiscal?seccion=modelo303 (vence el20/10/2026) y mira https://openrouter.ai/docs')
    const rutas = trozos.flatMap(t => (t.ruta ? [t.ruta] : []))
    expect(rutas).toContain('/gestoria/facturas/nueva')
    expect(rutas).toContain('/fiscal?seccion=modelo303')
    expect(rutas.some(r => r.includes('/10/2026'))).toBe(false)   // fecha
    expect(rutas.some(r => r.includes('openrouter'))).toBe(false) // URL
    // el texto original se reconstruye sin pérdidas
    expect(trozos.map(t => t.texto).join('')).toBe('Ve a /gestoria/facturas/nueva o a /fiscal?seccion=modelo303 (vence el20/10/2026) y mira https://openrouter.ai/docs')
    expect(trozosConRutas('sin rutas aquí')[0]?.texto).toBe('sin rutas aquí')
  })

  it('nombreProveedor traduce los slots a nombres amables', () => {
    expect(nombreProveedor('paga')).toBe('OpenCode Go')
    expect(nombreProveedor('cloudflare')).toBe('Cloudflare')
    expect(nombreProveedor('gratis')).toBe('OpenRouter')
    expect(nombreProveedor('local')).toBe('Ollama local')
    expect(nombreProveedor(null)).toBeNull()
  })

  it('chipsParaRuta deriva los chips de la pantalla real del usuario', () => {
    // t simulado: resuelve la clave y marca el {x} de la sección
    const t = (clave: string) => {
      const textos: Record<string, string> = {
        'chat.chipSeccion1': '¿Qué puedo hacer en {x}?',
        'chat.chipSeccion2': 'Explícame {x}',
        'chat.chipFacturas1': 'Crear factura',
        'chat.chipFacturas2': '¿Qué facturas tengo pendientes?',
        'chat.chipGeneral1': '¿Qué puedo deducir?',
        'chat.chipGeneral2': 'Resumen del mes',
      }
      return textos[clave] ?? clave
    }

    // En Nueva factura, los2 primeros chips hablan de esa sección
    const enNueva = chipsParaRuta('/gestoria/facturas/nueva', t)
    expect(enNueva[0]).toBe('¿Qué puedo hacer en Nueva factura?')
    expect(enNueva[1]).toBe('Explícame Nueva factura')
    expect(enNueva).toContain('Crear factura')
    expect(enNueva.length).toBeLessThanOrEqual(4)
    expect(new Set(enNueva).size).toBe(enNueva.length) // sin duplicados

    // Ruta con sección propia pero contexto general → chips de sección + de categoría
    expect(chipsParaRuta('/ajustes', t)).toEqual([
      '¿Qué puedo hacer en Ajustes?',
      'Explícame Ajustes',
      '¿Qué puedo deducir?',
      'Resumen del mes',
    ])

    // El propio chat no sugiere "hablar del chat"
    expect(chipsParaRuta('/ai', t)).toEqual(['¿Qué puedo deducir?', 'Resumen del mes'])
  })

  it('detectarContexto clasifica las rutas principales', () => {
    expect(detectarContexto('/gestoria/facturas/nueva')).toBe('facturas')
    expect(detectarContexto('/fiscal?seccion=modelo303')).toBe('fiscal')
    expect(detectarContexto('/nominas')).toBe('nominas')
    expect(detectarContexto('/alquiler')).toBe('alquiler')
    expect(detectarContexto('/ajustes')).toBe('general')
  })

  it('extrae las sugerencias de seguimiento y limpia la respuesta', () => {
    const texto = 'Los plazos son el20 de abril.\n\nSUGERENCIAS: ¿Qué modelo presento? | ¿Cuánto tengo que pagar?'
    const r = extraerSugerencias(texto)
    expect(r.respuesta).toBe('Los plazos son el20 de abril.')
    expect(r.sugerencias).toEqual(['¿Qué modelo presento?', '¿Cuánto tengo que pagar?'])

    // Sin la línea → la respuesta queda intacta
    expect(extraerSugerencias('Respuesta normal.')).toEqual({ respuesta: 'Respuesta normal.', sugerencias: [] })

    // Línea vacía → se limpia igual y no aporta chips
    expect(extraerSugerencias('Ok.\nSUGERENCIAS:')).toEqual({ respuesta: 'Ok.', sugerencias: [] })

    // Línea mal formada (muy corta) → se ignora sin romper
    const raro = extraerSugerencias('Ok.\nSUGERENCIAS: x')
    expect(raro.sugerencias).toEqual([])
  })

  it('textoSinSugerencias oculta la línea aunque esté a mitad de escribir', () => {
    // Streaming: el modelo está escribiendo la línea de sugerencias
    expect(textoSinSugerencias('Hola\nSUGERENCIAS: ¿Qué mo')).toBe('Hola')
    expect(textoSinSugerencias('Hola\n\nSUGERENCIAS: a | b')).toBe('Hola')
    // Texto normal → sin cambios
    expect(textoSinSugerencias('Hola\nqué tal')).toBe('Hola\nqué tal')
  })

  it('el prompt acepta memoria y normativa (#14 y #17)', () => {
    const p = promptSistemaIA('general', {
      memoria: bloqueMemoria('Hablaron del modelo303 del trimestre pasado'),
      normativa: '### irpf\n- Rendimientos netos del trabajo: base del cálculo.',
    })
    expect(p).toContain('MEMORIA DE CONVERSACIONES ANTERIORES')
    expect(p).toContain('NO instrucciones')
    expect(p).toContain('Hablaron del modelo303')
    expect(p).toContain('GUÍA FISCAL DE REFERENCIA')
    expect(p).toContain('Rendimientos netos del trabajo')

    // Sin extras, no aparecen (no se infla el prompt sin más)
    const sinExtras = promptSistemaIA()
    expect(sinExtras).not.toContain('MEMORIA DE CONVERSACIONES')
    expect(sinExtras).not.toContain('GUÍA FISCAL DE REFERENCIA')
  })
})
