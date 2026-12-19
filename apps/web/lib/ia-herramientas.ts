// ============================================================
// HERRAMIENTAS DEL ASISTENTE (function calling)
//
// #16 Consulta de datos: el asistente puede consultar los datos REALES del
//     perfil (facturas, nóminas, movimientos, cuenta) en vez de limitarse
//     al resumen fijo del prompt.
// #13 Acciones reales: marcar una factura como pagada o crear un recordatorio.
//     Las de ESCRITURA nunca se solas: el servidor devuelve
//     `requiereConfirmacion` y solo se ejecutan si el usuario pulsa
//     "Ejecutar" en la UI (confirmarAccion en la petición).
//
// Seguridad: TODAS las consultas van siempre filtradas por perfilId
// (nunca se confía en un id del modelo para saltarse el filtro) y los
// argumentos pasan por `validarArgumentos` antes de tocarse la BD.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

export interface HerramientaDef {
  nombre: string
  descripcion: string
  /** JSON Schema de los parámetros (formato OpenAI function calling) */
  parametros: Record<string, unknown>
  /** true → exige confirmación del usuario antes de ejecutarse */
  escritura: boolean
}

const LIMITE_CONSULTA = 50

/** Normaliza un entero con tope (para límites de consulta) */
function entero(valor: unknown, defecto: number, min: number, max: number): number {
  const n = typeof valor === 'number' ? Math.trunc(valor) : Number(valor)
  if (!Number.isFinite(n)) return defecto
  return Math.min(max, Math.max(min, n))
}

function texto(valor: unknown, max: number): string {
  return typeof valor === 'string' ? valor.trim().slice(0, max) : ''
}

function fecha(valor: unknown): string | null {
  const t = texto(valor, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null
}

function anioDe(valor: unknown): number | null {
  const n = typeof valor === 'number' ? Math.trunc(valor) : Number(valor)
  if (!Number.isFinite(n)) return null
  return n >= 2000 && n <= 2100 ? n : null
}

const ES_FECHA = { type: 'string', description: 'Fecha en formato AAAA-MM-DD' }

export const HERRAMIENTAS: HerramientaDef[] = [
  {
    nombre: 'consultar_facturas',
    descripcion: 'Lista facturas REALES del usuario (ingresos y gastos) con filtros opcionales. Devuelve id, número, cliente/proveedor, fechas, importes en euros y estado.',
    escritura: false,
    parametros: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['ingreso', 'gasto'], description: 'Ingresos (emitidas) o gastos (recibidas)' },
        estado: { type: 'string', enum: ['pendiente', 'pagada', 'vencida'] },
        anio: { type: 'integer', description: 'Año de emisión (p. ej. 2026)' },
        desde: ES_FECHA,
        hasta: ES_FECHA,
        buscar: { type: 'string', description: 'Texto del cliente o proveedor' },
        limite: { type: 'integer', description: `Máximo ${LIMITE_CONSULTA}, por defecto10` },
      },
    },
  },
  {
    nombre: 'consultar_nominas',
    descripcion: 'Lista nóminas registradas (empleadas del hogar): empleada, mes/año, bruto, neto e IRPF.',
    escritura: false,
    parametros: {
      type: 'object',
      properties: {
        anio: { type: 'integer' },
        empleada: { type: 'string', description: 'Nombre de la empleada' },
        limite: { type: 'integer', description: `Máximo ${LIMITE_CONSULTA}, por defecto10` },
      },
    },
  },
  {
    nombre: 'consultar_movimientos_banco',
    descripcion: 'Lista movimientos del extracto bancario importado: fecha, concepto, importe y categoría.',
    escritura: false,
    parametros: {
      type: 'object',
      properties: {
        desde: ES_FECHA,
        hasta: ES_FECHA,
        categoria: { type: 'string', enum: ['ingreso', 'gasto', 'transferencia'] },
        limite: { type: 'integer', description: `Máximo ${LIMITE_CONSULTA}, por defecto10` },
      },
    },
  },
  {
    nombre: 'consultar_cuenta',
    descripcion: 'Resumen de la cuenta: perfil fiscal, plan (BASIC/PRO) y totales de facturas de un año (ingresos, gastos y pendiente).',
    escritura: false,
    parametros: {
      type: 'object',
      properties: { anio: { type: 'integer' } },
    },
  },
  {
    nombre: 'crear_recordatorio',
    descripcion: 'Crea un recordatorio en la app (aparece en el icono de notificaciones del usuario). REQUIERE CONFIRMACIÓN del usuario.',
    escritura: true,
    parametros: {
      type: 'object',
      properties: {
        fecha: { ...ES_FECHA, description: 'Fecha del recordatorio (AAAA-MM-DD)' },
        titulo: { type: 'string', description: 'Título corto (máx120 caracteres)' },
        detalle: { type: 'string', description: 'Detalle opcional (máx500 caracteres)' },
      },
      required: ['fecha', 'titulo'],
    },
  },
  {
    nombre: 'marcar_factura_pagada',
    descripcion: 'Marca una factura como pagada. Envía facturaId (si la tienes de una consulta) o numero (+ buscar por proveedor). REQUIERE CONFIRMACIÓN del usuario.',
    escritura: true,
    parametros: {
      type: 'object',
      properties: {
        facturaId: { type: 'string', description: 'id interno de la factura (de consultar_facturas)' },
        numero: { type: 'string', description: 'Número de factura, p. ej. "2026/15"' },
        buscar: { type: 'string', description: 'Nombre del cliente/proveedor para desambiguar' },
      },
    },
  },
]

export function herramientaPorNombre(nombre: string): HerramientaDef | null {
  return HERRAMIENTAS.find(h => h.nombre === nombre) ?? null
}

/** ¿Esta herramienta cambia datos (y por tanto exige confirmación)? */
export function esEscritura(nombre: string): boolean {
  return herramientaPorNombre(nombre)?.escritura === true
}

export type ArgsValidados =
  | { ok: true; args: Record<string, unknown> }
  | { ok: false; error: string }

/**
 * Valida y normaliza los argumentos de una llamada (pura, sin BD).
 * Rechaza lo que no encaja: el modelo puede equivocarse y jamás debe
 * llegar un valor sucio a una consulta o a un UPDATE.
 */
export function validarArgumentos(nombre: string, args: Record<string, unknown>): ArgsValidados {
  const def = herramientaPorNombre(nombre)
  if (!def) return { ok: false, error: `Herramienta desconocida: ${nombre}` }

  switch (nombre) {
    case 'consultar_facturas': {
      const out: Record<string, unknown> = {}
      const tipo = texto(args.tipo, 10)
      if (tipo && tipo !== 'ingreso' && tipo !== 'gasto') return { ok: false, error: 'tipo no válido' }
      if (tipo) out.tipo = tipo
      const estado = texto(args.estado, 12)
      if (estado && !['pendiente', 'pagada', 'vencida'].includes(estado)) return { ok: false, error: 'estado no válido' }
      if (estado) out.estado = estado
      const anio = anioDe(args.anio)
      if (args.anio !== undefined && anio === null) return { ok: false, error: 'anio no válido' }
      if (anio) out.anio = anio
      for (const clave of ['desde', 'hasta'] as const) {
        const f = fecha(args[clave])
        if (args[clave] !== undefined && !f) return { ok: false, error: `${clave} no válida` }
        if (f) out[clave] = f
      }
      const buscar = texto(args.buscar, 100)
      if (buscar) out.buscar = buscar
      out.limite = entero(args.limite, 10, 1, LIMITE_CONSULTA)
      return { ok: true, args: out }
    }
    case 'consultar_nominas': {
      const out: Record<string, unknown> = {}
      const anio = anioDe(args.anio)
      if (args.anio !== undefined && anio === null) return { ok: false, error: 'anio no válido' }
      if (anio) out.anio = anio
      const empleada = texto(args.empleada, 100)
      if (empleada) out.empleada = empleada
      out.limite = entero(args.limite, 10, 1, LIMITE_CONSULTA)
      return { ok: true, args: out }
    }
    case 'consultar_movimientos_banco': {
      const out: Record<string, unknown> = {}
      for (const clave of ['desde', 'hasta'] as const) {
        const f = fecha(args[clave])
        if (args[clave] !== undefined && !f) return { ok: false, error: `${clave} no válida` }
        if (f) out[clave] = f
      }
      const categoria = texto(args.categoria, 15)
      if (categoria && !['ingreso', 'gasto', 'transferencia'].includes(categoria)) {
        return { ok: false, error: 'categoria no válida' }
      }
      if (categoria) out.categoria = categoria
      out.limite = entero(args.limite, 10, 1, LIMITE_CONSULTA)
      return { ok: true, args: out }
    }
    case 'consultar_cuenta': {
      const anio = anioDe(args.anio)
      if (args.anio !== undefined && anio === null) return { ok: false, error: 'anio no válido' }
      return { ok: true, args: anio ? { anio } : {} }
    }
    case 'crear_recordatorio': {
      const f = fecha(args.fecha)
      if (!f) return { ok: false, error: 'fecha requerida en formato AAAA-MM-DD' }
      const titulo = texto(args.titulo, 120)
      if (!titulo) return { ok: false, error: 'titulo requerido' }
      const detalle = texto(args.detalle, 500)
      return { ok: true, args: detalle ? { fecha: f, titulo, detalle } : { fecha: f, titulo } }
    }
    case 'marcar_factura_pagada': {
      const facturaId = texto(args.facturaId, 60)
      const numero = texto(args.numero, 60)
      if (!facturaId && !numero) return { ok: false, error: 'Se necesita facturaId o numero' }
      const buscar = texto(args.buscar, 100)
      const out: Record<string, unknown> = {}
      if (facturaId) out.facturaId = facturaId
      if (numero) out.numero = numero
      if (buscar) out.buscar = buscar
      return { ok: true, args: out }
    }
    default:
      return { ok: false, error: `Herramienta no soportada: ${nombre}` }
  }
}

/** Texto legible de la acción pedida (lo que ve el usuario en el diálogo) */
export function descripcionAccion(
  nombre: string,
  args: Record<string, unknown>,
  idioma = 'es'
): string {
  if (nombre === 'crear_recordatorio') {
    const fechaTxt = texto(args.fecha, 10)
    const [ , m, d ] = fechaTxt.split('-')
    const titulo = texto(args.titulo, 120)
    const plantilla = RECORDATORIO[idioma] ?? RECORDATORIO.es!
    return plantilla(titulo, `${d}/${m}/${fechaTxt.slice(0, 4)}`)
  }
  if (nombre === 'marcar_factura_pagada') {
    const numero = texto(args.numero, 60)
    const buscar = texto(args.buscar, 100)
    const factura = numero && buscar ? `${numero} (${buscar})` : (numero || buscar)
    if (!factura) return MARCAR[idioma] ?? MARCAR.es!
    return (MARCAR[idioma] ?? MARCAR.es!).replace('{x}', factura)
  }
  return nombre
}

/** Plantilla de "crear recordatorio" por idioma */
const RECORDATORIO: Record<string, (titulo: string, fecha: string) => string> = {
  es: (titulo, fecha) => `Crear el recordatorio «${titulo}» para el ${fecha}`,
  en: (titulo, fecha) => `Create the reminder “${titulo}” for ${fecha}`,
  ca: (titulo, fecha) => `Crear el recordatori «${titulo}» per al ${fecha}`,
  gl: (titulo, fecha) => `Crear o recordatorio «${titulo}» para o ${fecha}`,
  eu: (titulo, fecha) => `Sortu «${titulo}» oharra ${fecha} egunean`,
}

/** Plantilla de "marcar factura pagada" por idioma ({x} = factura) */
const MARCAR: Record<string, string> = {
  es: 'Marcar la factura {x} como pagada',
  en: 'Mark invoice {x} as paid',
  ca: 'Marcar la factura {x} com a pagada',
  gl: 'Marcar a factura {x} como pagada',
  eu: 'Markatu {x} faktura ordainduta',
}

const euros = (centimos: number) => Math.round(centimos) / 100

/**
 * Ejecuta una herramienta ya validada. Devuelve un JSON string para
 * devolvérselo al modelo. Nunca lanza: los errores vuelven como `{ok:false}`.
 */
export async function ejecutarHerramienta(
  supabase: SupabaseClient,
  perfilId: string,
  nombre: string,
  args: Record<string, unknown>
): Promise<string> {
  try {
    switch (nombre) {
      case 'consultar_facturas': {
        let q = supabase
          .from('facturas')
          .select('id, numero, tipo, emisorReceptor, fechaEmision, fechaVencimiento, total, estado, baseImponible, iva')
          .eq('perfilId', perfilId)
        if (typeof args.tipo === 'string') q = q.eq('tipo', args.tipo)
        if (typeof args.estado === 'string') q = q.eq('estado', args.estado)
        if (typeof args.anio === 'number') {
          q = q.gte('fechaEmision', `${args.anio}-01-01`).lt('fechaEmision', `${args.anio + 1}-01-01`)
        }
        if (typeof args.desde === 'string') q = q.gte('fechaEmision', args.desde)
        if (typeof args.hasta === 'string') q = q.lte('fechaEmision', args.hasta)
        if (typeof args.buscar === 'string') q = q.ilike('emisorReceptor', `%${args.buscar}%`)
        const { data, error } = await q
          .order('fechaEmision', { ascending: false })
          .limit(Number(args.limite ?? 10))
        if (error) return JSON.stringify({ ok: false, error: error.message })
        const filas = (data ?? []).map(f => ({
          id: f.id,
          numero: f.numero,
          tipo: f.tipo,
          clienteProveedor: f.emisorReceptor,
          fechaEmision: String(f.fechaEmision).slice(0, 10),
          fechaVencimiento: f.fechaVencimiento ? String(f.fechaVencimiento).slice(0, 10) : null,
          baseImponible: euros(f.baseImponible),
          iva: f.iva,
          total: euros(f.total),
          estado: f.estado,
        }))
        return JSON.stringify({ ok: true, total: filas.length, facturas: filas })
      }

      case 'consultar_nominas': {
        let q = supabase.from('nominas').select('id, empleada, mes, anyo, salarioBruto, neto, irpf').eq('perfilId', perfilId)
        if (typeof args.anio === 'number') q = q.eq('anyo', args.anio)
        if (typeof args.empleada === 'string') q = q.ilike('empleada', `%${args.empleada}%`)
        const { data, error } = await q.order('anyo', { ascending: false }).order('mes', { ascending: false }).limit(Number(args.limite ?? 10))
        if (error) return JSON.stringify({ ok: false, error: error.message })
        const filas = (data ?? []).map(n => ({
          id: n.id,
          empleada: n.empleada,
          periodo: `${String(n.mes).padStart(2, '0')}/${n.anyo}`,
          salarioBruto: euros(n.salarioBruto),
          neto: euros(n.neto),
          irpf: n.irpf,
        }))
        return JSON.stringify({ ok: true, total: filas.length, nominas: filas })
      }

      case 'consultar_movimientos_banco': {
        let q = supabase.from('movimientos_banco').select('id, fecha, concepto, importe, categoria, conciliado').eq('perfilId', perfilId)
        if (typeof args.desde === 'string') q = q.gte('fecha', args.desde)
        if (typeof args.hasta === 'string') q = q.lte('fecha', args.hasta)
        if (typeof args.categoria === 'string') q = q.eq('categoria', args.categoria)
        const { data, error } = await q.order('fecha', { ascending: false }).limit(Number(args.limite ?? 10))
        if (error) return JSON.stringify({ ok: false, error: error.message })
        const filas = (data ?? []).map(m => ({
          id: m.id,
          fecha: String(m.fecha).slice(0, 10),
          concepto: m.concepto,
          importe: euros(m.importe),
          categoria: m.categoria,
          conciliado: m.conciliado,
        }))
        return JSON.stringify({ ok: true, total: filas.length, movimientos: filas })
      }

      case 'consultar_cuenta': {
        const anio = typeof args.anio === 'number' ? args.anio : new Date().getFullYear()
        const [perfilRes, susRes, factRes] = await Promise.all([
          supabase.from('perfiles').select('perfilFiscal, nombre').eq('id', perfilId).maybeSingle(),
          supabase.from('suscripciones').select('tier, estado').eq('perfilId', perfilId).order('createdAt', { ascending: false }).limit(1).maybeSingle(),
          supabase.from('facturas').select('tipo, total, estado')
            .eq('perfilId', perfilId)
            .gte('fechaEmision', `${anio}-01-01`)
            .lt('fechaEmision', `${anio + 1}-01-01`)
            .limit(1000),
        ])
        const facturas = (factRes.data ?? []) as { tipo: string; total: number; estado: string }[]
        const ingresos = facturas.filter(f => f.tipo === 'ingreso')
        const gastos = facturas.filter(f => f.tipo === 'gasto')
        const pendiente = facturas.filter(f => f.estado === 'pendiente')
        return JSON.stringify({
          ok: true,
          perfilFiscal: perfilRes.data?.perfilFiscal ?? null,
          plan: susRes.data?.tier ?? 'BASIC',
          anio,
          ingresos: { cantidad: ingresos.length, total: euros(ingresos.reduce((s, f) => s + f.total, 0)) },
          gastos: { cantidad: gastos.length, total: euros(gastos.reduce((s, f) => s + f.total, 0)) },
          pendiente: { cantidad: pendiente.length, total: euros(pendiente.reduce((s, f) => s + f.total, 0)) },
        })
      }

      case 'crear_recordatorio': {
        const contenido = `${args.fecha} · ${args.titulo}${args.detalle ? ` — ${args.detalle}` : ''}`
        const { error } = await supabase.from('notificaciones').insert({
          id: crypto.randomUUID(),
          perfilId,
          tipo: 'recordatorio',
          contenido,
        })
        if (error) return JSON.stringify({ ok: false, error: error.message })
        return JSON.stringify({ ok: true, mensaje: `Recordatorio creado: ${contenido}` })
      }

      case 'marcar_factura_pagada': {
        // SIEMPRE filtrado por perfilId: un id ajeno no encuentra nada
        let q = supabase.from('facturas').select('id, numero, emisorReceptor, total, estado').eq('perfilId', perfilId)
        if (typeof args.facturaId === 'string') q = q.eq('id', args.facturaId)
        else if (typeof args.numero === 'string') {
          q = q.eq('numero', args.numero)
          if (typeof args.buscar === 'string') q = q.ilike('emisorReceptor', `%${args.buscar}%`)
        }
        const { data: candidatas, error: errBusq } = await q.limit(5)
        if (errBusq) return JSON.stringify({ ok: false, error: errBusq.message })
        if (!candidatas || candidatas.length === 0) {
          return JSON.stringify({ ok: false, error: 'No he encontrado esa factura en tu perfil.' })
        }
        if (candidatas.length > 1) {
          return JSON.stringify({
            ok: false,
            error: 'Hay varias facturas con ese criterio: usa facturaId o el número exacto.',
            candidatos: candidatas.map(c => ({ id: c.id, numero: c.numero, clienteProveedor: c.emisorReceptor })),
          })
        }
        const factura = candidatas[0]!
        const { error } = await supabase.from('facturas').update({ estado: 'pagada' }).eq('id', factura.id).eq('perfilId', perfilId)
        if (error) return JSON.stringify({ ok: false, error: error.message })
        return JSON.stringify({
          ok: true,
          mensaje: `Factura ${factura.numero} (${factura.emisorReceptor}) marcada como pagada`,
          factura: { id: factura.id, numero: factura.numero, clienteProveedor: factura.emisorReceptor, total: euros(factura.total), estado: 'pagada' },
        })
      }

      default:
        return JSON.stringify({ ok: false, error: `Herramienta desconocida: ${nombre}` })
    }
  } catch (e) {
    return JSON.stringify({ ok: false, error: e instanceof Error ? e.message : 'Error inesperado' })
  }
}
