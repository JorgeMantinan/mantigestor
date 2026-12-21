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
import { generarSiguienteNumeroFactura, detectarDuplicados } from '@mantigestor/utils'
import { escapeHtml } from '@/lib/escape-html'
import { regenerarModelosPeriodo } from '@/lib/fiscal/modelos-generados'
import type { Trimestre } from '@/lib/fiscal/generador-modelos'
import { esUrlStorageSegura, extraerTextoPdfBuffer } from '@/lib/ocr'
import { firmarUrlAdmin, carpetaDeUrlStorage } from '@/lib/storage-server'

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
    nombre: 'consultar_resumen_mes',
    descripcion: 'Resumen de UN mes: facturas emitidas/recibidas con importes, nóminas, movimientos de banco y documentos subidos. Ideal para "¿qué hice este mes?" o "resume diciembre".',
    escritura: false,
    parametros: {
      type: 'object',
      properties: {
        anio: { type: 'integer', description: 'Ej:2026 (por defecto el actual)' },
        mes: { type: 'integer', description: '1-12 (por defecto el mes en curso)' },
      },
    },
  },
  {
    nombre: 'consultar_documentos',
    descripcion: 'Lista los documentos que el usuario ha subido (PDFs y fotos de facturas, nóminas, alquileres…): id, tipo, nombre y fecha.',
    escritura: false,
    parametros: {
      type: 'object',
      properties: {
        tipo: { type: 'string', description: 'Filtro: factura | nomina | alquiler | trimestre | alumno | otro' },
        limite: { type: 'integer', description: `Máximo ${LIMITE_CONSULTA}, por defecto10` },
      },
    },
  },
  {
    nombre: 'leer_documento',
    descripcion: 'Lee el TEXTO de un PDF subido por el usuario (nómina, factura, contrato…). Devuelve el contenido truncado; si el PDF está escaneado sin capa de texto, lo dice. NO cambia nada: no necesita confirmación.',
    escritura: false,
    parametros: {
      type: 'object',
      properties: {
        documentoId: { type: 'string', description: 'id del documento (de consultar_documentos)' },
      },
      required: ['documentoId'],
    },
  },
  {
    nombre: 'exportar_facturas',
    descripcion: 'Prepara un CSV con sus facturas para que el usuario lo descargue (se abre en Excel). El recuento va en tu respuesta; las filas van directas al botón de descarga. NO cambia nada: no necesita confirmación.',
    escritura: false,
    parametros: {
      type: 'object',
      properties: {
        desde: ES_FECHA,
        hasta: ES_FECHA,
        tipo: { type: 'string', enum: ['ingreso', 'gasto'] },
        limite: { type: 'integer', description: 'Máximo1000, por defecto500' },
      },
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
  {
    nombre: 'crear_factura',
    descripcion: 'Crea una factura (ingreso o gasto) con numeración automática del año. REQUIERE CONFIRMACIÓN del usuario.',
    escritura: true,
    parametros: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['ingreso', 'gasto'], description: 'ingreso = factura emitida a un cliente; gasto = factura recibida de un proveedor' },
        emisorReceptor: { type: 'string', description: 'Nombre del cliente (ingreso) o del proveedor (gasto)' },
        nifContraparte: { type: 'string', description: 'NIF/CIF de la contraparte (opcional)' },
        fechaEmision: ES_FECHA,
        baseImponible: { type: 'number', description: 'Base imponible en EUROS (sin IVA)' },
        iva: { type: 'number', description: 'Tipo de IVA en % (0, 4, 10, 21…)' },
        total: { type: 'number', description: 'Total en EUROS; si no lo das, se calcula base + IVA' },
        estado: { type: 'string', enum: ['pendiente', 'pagada'], description: 'Por defecto pendiente' },
        notas: { type: 'string', description: 'Notas internas (opcional)' },
      },
      required: ['tipo', 'emisorReceptor', 'fechaEmision', 'baseImponible', 'iva'],
    },
  },
  {
    nombre: 'conciliar_movimiento',
    descripcion: 'Vincula un movimiento del extracto bancario con una factura (evita el doble cómputo en el dashboard). REQUIERE CONFIRMACIÓN del usuario.',
    escritura: true,
    parametros: {
      type: 'object',
      properties: {
        movimientoId: { type: 'string', description: 'id del movimiento (de consultar_movimientos_banco)' },
        facturaId: { type: 'string', description: 'id de la factura (de consultar_facturas)' },
      },
      required: ['movimientoId', 'facturaId'],
    },
  },
  {
    nombre: 'enviar_factura_email',
    descripcion: 'Envía una factura por email al cliente/proveedor. REQUIERE CONFIRMACIÓN del usuario.',
    escritura: true,
    parametros: {
      type: 'object',
      properties: {
        facturaId: { type: 'string', description: 'id de la factura (de consultar_facturas)' },
        email: { type: 'string', description: 'Dirección de email del destinatario' },
      },
      required: ['facturaId', 'email'],
    },
  },
  {
    nombre: 'generar_modelo',
    descripcion: 'Genera (o regenera) los modelos fiscales de un trimestre desde sus facturas reales y los guarda en /fiscal (p. ej.303 y111 del T2). REQUIERE CONFIRMACIÓN del usuario.',
    escritura: true,
    parametros: {
      type: 'object',
      properties: {
        anyo: { type: 'integer', description: 'Ej:2026' },
        trimestre: { type: 'integer', enum: [1, 2, 3, 4] },
      },
      required: ['anyo', 'trimestre'],
    },
  },
  {
    nombre: 'crear_pago_recurrente',
    descripcion: 'Programa un pago/ingreso que se repite cada mes (se genera la factura automáticamente el día indicado). REQUIERE CONFIRMACIÓN del usuario.',
    escritura: true,
    parametros: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['ingreso', 'gasto'] },
        emisorReceptor: { type: 'string', description: 'Cliente (ingreso) o proveedor (gasto)' },
        nifContraparte: { type: 'string' },
        concepto: { type: 'string', description: 'Descripción corta (opcional)' },
        baseImponible: { type: 'number', description: 'Base en EUROS (sin IVA)' },
        iva: { type: 'number', enum: [0, 4, 10, 21] },
        diaGeneracion: { type: 'integer', description: 'Día del mes1-28 en que se genera' },
        notas: { type: 'string' },
      },
      required: ['tipo', 'emisorReceptor', 'baseImponible', 'iva', 'diaGeneracion'],
    },
  },
  {
    nombre: 'consultar_duplicados',
    descripcion: 'Lista facturas que parecen DUPLICADAS (misma contraparte, mismo importe y fechas cercanas) para que el usuario decida cuál borrar. Solo lectura.',
    escritura: false,
    parametros: {
      type: 'object',
      properties: {},
    },
  },
  {
    nombre: 'gestionar_preferencia',
    descripcion: 'Guarda o borra una preferencia del asistente que le ha dicho el usuario ("usa siempre euros", "no me avises de gastos"). Se guardan como texto y se respetan en todas sus conversaciones. REQUIERE CONFIRMACIÓN del usuario.',
    escritura: true,
    parametros: {
      type: 'object',
      properties: {
        accion: { type: 'string', enum: ['guardar', 'borrar'] },
        texto: { type: 'string', description: 'La preferencia (máx200 caracteres); al borrar, un fragmento que la identifique' },
      },
      required: ['accion', 'texto'],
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
    case 'consultar_resumen_mes': {
      const anio = anioDe(args.anio) ?? new Date().getFullYear()
      const mesCrudo = Number(args.mes)
      const mes = Number.isFinite(mesCrudo) && args.mes !== undefined
        ? Math.min(12, Math.max(1, Math.trunc(mesCrudo)))
        : new Date().getMonth() + 1
      return { ok: true, args: { anio, mes } }
    }
    case 'consultar_documentos': {
      const tipo = texto(args.tipo, 30)
      const limite = entero(args.limite, 10, 1, LIMITE_CONSULTA)
      return { ok: true, args: { ...(tipo ? { tipo } : {}), limite } }
    }
    case 'leer_documento': {
      const documentoId = texto(args.documentoId, 60)
      if (!documentoId) return { ok: false, error: 'documentoId requerido' }
      return { ok: true, args: { documentoId } }
    }
    case 'exportar_facturas': {
      const out: Record<string, unknown> = {}
      for (const clave of ['desde', 'hasta'] as const) {
        const f = fecha(args[clave])
        if (args[clave] !== undefined && !f) return { ok: false, error: `${clave} no válida` }
        if (f) out[clave] = f
      }
      const tipo = texto(args.tipo, 10)
      if (tipo && tipo !== 'ingreso' && tipo !== 'gasto') return { ok: false, error: 'tipo no válido' }
      if (tipo) out.tipo = tipo
      out.limite = entero(args.limite, 500, 1, 1000)
      return { ok: true, args: out }
    }
    case 'gestionar_preferencia': {
      const accion = texto(args.accion, 10)
      if (accion !== 'guardar' && accion !== 'borrar') return { ok: false, error: 'accion debe ser guardar o borrar' }
      const pref = texto(args.texto, 200)
      if (pref.length < 3) return { ok: false, error: 'texto demasiado corto' }
      return { ok: true, args: { accion, texto: pref } }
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
    case 'crear_factura': {
      const tipo = texto(args.tipo, 10)
      if (tipo !== 'ingreso' && tipo !== 'gasto') return { ok: false, error: 'tipo debe ser ingreso o gasto' }
      const quien = texto(args.emisorReceptor, 100)
      if (!quien) return { ok: false, error: 'emisorReceptor requerido' }
      const f = fecha(args.fechaEmision)
      if (!f) return { ok: false, error: 'fechaEmision en formato AAAA-MM-DD' }
      const base = Number(args.baseImponible)
      if (!Number.isFinite(base) || base <= 0 || base > 1_000_000) return { ok: false, error: 'baseImponible no válida' }
      const iva = Number(args.iva)
      if (!Number.isFinite(iva) || iva < 0 || iva > 100) return { ok: false, error: 'iva entre0 y100' }
      const totalCrudo = args.total
      const total = totalCrudo === undefined || totalCrudo === null ? undefined : Number(totalCrudo)
      if (total !== undefined && (!Number.isFinite(total) || total <= 0 || total > 2_000_000)) {
        return { ok: false, error: 'total no válido' }
      }
      const estado = texto(args.estado, 12) || 'pendiente'
      if (estado !== 'pendiente' && estado !== 'pagada') return { ok: false, error: 'estado no válido' }
      const nif = texto(args.nifContraparte, 20)
      const notas = texto(args.notas, 300)
      return {
        ok: true,
        args: {
          tipo,
          emisorReceptor: quien,
          fechaEmision: f,
          baseImponible: base,
          iva,
          estado,
          ...(total !== undefined ? { total } : {}),
          ...(nif ? { nifContraparte: nif } : {}),
          ...(notas ? { notas } : {}),
        },
      }
    }
    case 'conciliar_movimiento': {
      const movimientoId = texto(args.movimientoId, 60)
      const facturaId = texto(args.facturaId, 60)
      if (!movimientoId || !facturaId) return { ok: false, error: 'movimientoId y facturaId son obligatorios' }
      return { ok: true, args: { movimientoId, facturaId } }
    }
    case 'enviar_factura_email': {
      const facturaId = texto(args.facturaId, 60)
      const email = texto(args.email, 254)
      if (!facturaId) return { ok: false, error: 'facturaId requerido' }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'email no válido' }
      return { ok: true, args: { facturaId, email } }
    }
    case 'generar_modelo': {
      const anyo = anioDe(args.anyo)
      if (anyo === null) return { ok: false, error: 'anyo no válido' }
      const trimestre = Number(args.trimestre)
      if (![1, 2, 3, 4].includes(trimestre)) return { ok: false, error: 'trimestre entre1 y4' }
      return { ok: true, args: { anyo, trimestre } }
    }
    case 'crear_pago_recurrente': {
      const tipo = texto(args.tipo, 10)
      if (tipo !== 'ingreso' && tipo !== 'gasto') return { ok: false, error: 'tipo debe ser ingreso o gasto' }
      const quien = texto(args.emisorReceptor, 200)
      if (!quien) return { ok: false, error: 'emisorReceptor requerido' }
      const base = Number(args.baseImponible)
      if (!Number.isFinite(base) || base <= 0 || base > 1_000_000) return { ok: false, error: 'baseImponible no válida' }
      const iva = Number(args.iva)
      if (![0, 4, 10, 21].includes(iva)) return { ok: false, error: 'iva debe ser0,4,10 o21' }
      const dia = Number(args.diaGeneracion)
      if (!Number.isFinite(dia) || dia < 1 || dia > 28) return { ok: false, error: 'diaGeneracion entre1 y28' }
      const nif = texto(args.nifContraparte, 20)
      const concepto = texto(args.concepto, 100)
      const notas = texto(args.notas, 300)
      return {
        ok: true,
        args: {
          tipo,
          emisorReceptor: quien,
          baseImponible: base,
          iva,
          diaGeneracion: Math.trunc(dia),
          ...(nif ? { nifContraparte: nif } : {}),
          ...(concepto ? { concepto } : {}),
          ...(notas ? { notas } : {}),
        },
      }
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
  if (nombre === 'crear_factura') {
    const etiquetas = ETIQUETAS_TIPO[idioma] ?? ETIQUETAS_TIPO.es!
    const tipo = etiquetas[args.tipo === 'gasto' ? 'gasto' : 'ingreso']
    const quien = texto(args.emisorReceptor, 60)
    const euros = Number(args.total ?? args.baseImponible ?? 0)
      .toLocaleString('es-ES', { maximumFractionDigits: 2 })
    const plantilla = CREAR_FACTURA[idioma] ?? CREAR_FACTURA.es!
    return plantilla(tipo, quien, euros)
  }
  if (nombre === 'conciliar_movimiento') {
    const mov = texto(args.movimientoId, 8)
    const fac = texto(args.facturaId, 8)
    const plantilla = CONCILIAR[idioma] ?? CONCILIAR.es!
    return plantilla.replace('{x}', `${mov} → ${fac}`)
  }
  if (nombre === 'enviar_factura_email') {
    const plantilla = ENVIAR_EMAIL[idioma] ?? ENVIAR_EMAIL.es!
    return plantilla(texto(args.facturaId, 8), texto(args.email, 60))
  }
  if (nombre === 'generar_modelo') {
    const plantilla = GENERAR_MODELO[idioma] ?? GENERAR_MODELO.es!
    return plantilla(String(args.trimestre ?? ''), String(args.anyo ?? ''))
  }
  if (nombre === 'crear_pago_recurrente') {
    const etiquetas = ETIQUETAS_TIPO[idioma] ?? ETIQUETAS_TIPO.es!
    const tipo = etiquetas[args.tipo === 'gasto' ? 'gasto' : 'ingreso']
    const quien = texto(args.emisorReceptor, 60)
    const euros = Number(args.baseImponible ?? 0).toLocaleString('es-ES', { maximumFractionDigits: 2 })
    const dia = String(args.diaGeneracion ?? '')
    const plantilla = PAGO_RECORRENTE[idioma] ?? PAGO_RECORRENTE.es!
    return plantilla(tipo, quien, euros, dia)
  }
  if (nombre === 'gestionar_preferencia') {
    const plantilla = PREFERENCIA[idioma] ?? PREFERENCIA.es!
    return plantilla(texto(args.accion, 10), texto(args.texto, 200))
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

/** Etiqueta del tipo de factura por idioma */
const ETIQUETAS_TIPO: Record<string, { ingreso: string; gasto: string }> = {
  es: { ingreso: 'ingreso', gasto: 'gasto' },
  en: { ingreso: 'income', gasto: 'expense' },
  ca: { ingreso: 'ingrés', gasto: 'despesa' },
  gl: { ingreso: 'ingreso', gasto: 'gasto' },
  eu: { ingreso: 'sarrera', gasto: 'gasto' },
}

/** Plantilla de "crear factura" por idioma */
const CREAR_FACTURA: Record<string, (tipo: string, quien: string, euros: string) => string> = {
  es: (tipo, quien, euros) => `Crear factura de ${tipo} de ${euros} € a ${quien}`,
  en: (tipo, quien, euros) => `Create an invoice (${tipo}) for ${euros} € to ${quien}`,
  ca: (tipo, quien, euros) => `Crear factura de ${tipo} de ${euros} € a ${quien}`,
  gl: (tipo, quien, euros) => `Crear factura de ${tipo} de ${euros} € a ${quien}`,
  eu: (tipo, quien, euros) => `${quien}(r)en ${euros} €-ko ${tipo} faktura sortu`,
}

/** Plantilla de "conciliar movimiento" por idioma ({x} = mov → factura) */
const CONCILIAR: Record<string, string> = {
  es: 'Vincular un movimiento bancario con una factura ({x})',
  en: 'Match a bank movement with an invoice ({x})',
  ca: 'Vincular un moviment bancari amb una factura ({x})',
  gl: 'Vincular un movemento bancario cunha factura ({x})',
  eu: 'Banku-mugimendua faktura batekin lotu ({x})',
}

/** Plantilla de "enviar factura por email" por idioma */
const ENVIAR_EMAIL: Record<string, (factura: string, email: string) => string> = {
  es: (f, e) => `Enviar la factura ${f} por email a ${e}`,
  en: (f, e) => `Email invoice ${f} to ${e}`,
  ca: (f, e) => `Enviar la factura ${f} per email a ${e}`,
  gl: (f, e) => `Enviar a factura ${f} por email a ${e}`,
  eu: (f, e) => `${f} faktura ${e} helbidera bidali`,
}

/** Plantilla de "generar modelos" por idioma ({t}=trimestre, {a}=año) */
const GENERAR_MODELO: Record<string, (t: string, a: string) => string> = {
  es: (t, a) => `Generar los modelos fiscales del T${t} de ${a}`,
  en: (t, a) => `Generate the tax forms for Q${t} ${a}`,
  ca: (t, a) => `Generar els models fiscals del T${t} de ${a}`,
  gl: (t, a) => `Xerar os modelos fiscais do T${t} de ${a}`,
  eu: (t, a) => `${a}ko ${t}. hiruhileko fiskalak sortu`,
}

/** Plantilla de "preferencia del asistente" por idioma */
const PREFERENCIA: Record<string, (accion: string, texto: string) => string> = {
  es: (a, x) => (a === 'borrar' ? `Borrar la preferencia «${x}»` : `Guardar la preferencia «${x}»`),
  en: (a, x) => (a === 'borrar' ? `Delete the preference “${x}”` : `Save the preference “${x}”`),
  ca: (a, x) => (a === 'borrar' ? `Esborrar la preferència «${x}»` : `Desar la preferència «${x}»`),
  gl: (a, x) => (a === 'borrar' ? `Borrar a preferencia «${x}»` : `Gardar a preferencia «${x}»`),
  eu: (a, x) => (a === 'borrar' ? `Ezabatu aukera «${x}»` : `Gorde aukera «${x}»`),
}

/** Plantilla de "pago recurrente" por idioma ({t}=tipo, {q}=quien, {e}=€, {d}=día) */
const PAGO_RECORRENTE: Record<string, (tipo: string, quien: string, euros: string, dia: string) => string> = {
  es: (tipo, quien, euros, dia) => `Programar pago recurrente (${tipo}) de ${euros} € a ${quien} el día ${dia}`,
  en: (tipo, quien, euros, dia) => `Schedule a recurring ${tipo} of ${euros} € to ${quien} on day ${dia}`,
  ca: (tipo, quien, euros, dia) => `Programar pagament recurrent (${tipo}) de ${euros} € a ${quien} el dia ${dia}`,
  gl: (tipo, quien, euros, dia) => `Programar pago recorrente (${tipo}) de ${euros} € a ${quien} o día ${dia}`,
  eu: (tipo, quien, euros, dia) => `${quien}(r)entzako ${euros} €-ko ${tipo} errepikakorra ${dia}. egunean programatu`,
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

      case 'exportar_facturas': {
        let consulta = supabase
          .from('facturas')
          .select('numero, tipo, emisorReceptor, fechaEmision, fechaVencimiento, baseImponible, iva, total, estado')
          .eq('perfilId', perfilId)
          .order('fechaEmision', { ascending: false })
          .limit(Number(args.limite ?? 500))
        if (typeof args.desde === 'string') consulta = consulta.gte('fechaEmision', args.desde)
        if (typeof args.hasta === 'string') consulta = consulta.lte('fechaEmision', args.hasta)
        if (typeof args.tipo === 'string' && args.tipo) consulta = consulta.eq('tipo', args.tipo)

        const { data, error } = await consulta
        if (error) return JSON.stringify({ ok: false, error: error.message })

        const filas: string[][] = [
          ['numero', 'tipo', 'cliente_proveedor', 'fechaEmision', 'vencimiento', 'base', 'iva_pct', 'total', 'estado'],
          ...(data ?? []).map(f => [
            String(f.numero),
            String(f.tipo),
            String(f.emisorReceptor),
            String(f.fechaEmision).slice(0, 10),
            f.fechaVencimiento ? String(f.fechaVencimiento).slice(0, 10) : '',
            euros(f.baseImponible).toFixed(2),
            String(f.iva),
            euros(f.total).toFixed(2),
            String(f.estado),
          ]),
        ]

        // `filas` solo lo consume la ruta para el botón de descarga: al modelo
        // se le pasa únicamente el recuento (para no llenarle el contexto)
        return JSON.stringify({
          ok: true,
          total: (data ?? []).length,
          filas,
          nota: 'CSV preparado: el usuario verá un botón para descargarlo',
        })
      }

      case 'consultar_resumen_mes': {
        const anio = Number(args.anio)
        const mes = Number(args.mes)
        const inicio = `${anio}-${String(mes).padStart(2, '0')}-01`
        const finMes = mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`

        const [facturasRes, nominasRes, movRes, docsRes] = await Promise.all([
          supabase.from('facturas')
            .select('tipo, total, estado, fechaEmision')
            .eq('perfilId', perfilId)
            .gte('fechaEmision', inicio)
            .lt('fechaEmision', finMes)
            .limit(1000),
          supabase.from('nominas')
            .select('empleada, neto, mes, anyo')
            .eq('perfilId', perfilId)
            .eq('anyo', anio)
            .eq('mes', mes)
            .limit(100),
          supabase.from('movimientos_banco')
            .select('importe, categoria')
            .eq('perfilId', perfilId)
            .gte('fecha', inicio)
            .lt('fecha', finMes)
            .limit(1000),
          supabase.from('documentos')
            .select('id, nombre, tipo')
            .eq('perfilId', perfilId)
            .gte('subidoEn', inicio)
            .lt('subidoEn', finMes)
            .limit(200),
        ])
        if (facturasRes.error) return JSON.stringify({ ok: false, error: facturasRes.error.message })

        const facturas = (facturasRes.data ?? []) as { tipo: string; total: number; estado: string }[]
        const emitidas = facturas.filter(f => f.tipo === 'ingreso')
        const recibidas = facturas.filter(f => f.tipo === 'gasto')
        const pendientes = facturas.filter(f => f.estado === 'pendiente')
        const movimientos = (movRes.data ?? []) as { importe: number; categoria: string | null }[]
        const abonos = movimientos.filter(m => m.importe >= 0)
        const cargos = movimientos.filter(m => m.importe < 0)

        return JSON.stringify({
          ok: true,
          periodo: `${anio}-${String(mes).padStart(2, '0')}`,
          facturas: {
            emitidas: { cantidad: emitidas.length, total: euros(emitidas.reduce((s, f) => s + f.total, 0)) },
            recibidas: { cantidad: recibidas.length, total: euros(recibidas.reduce((s, f) => s + f.total, 0)) },
            pendientes: { cantidad: pendientes.length, total: euros(pendientes.reduce((s, f) => s + f.total, 0)) },
          },
          nominas: {
            cantidad: ((nominasRes.data ?? []) as { neto: number }[]).length,
            netoTotal: euros(((nominasRes.data ?? []) as { neto: number }[]).reduce((s, n) => s + n.neto, 0)),
          },
          movimientosBanco: {
            cantidad: movimientos.length,
            abonos: { cantidad: abonos.length, total: euros(abonos.reduce((s, m) => s + m.importe, 0)) },
            cargos: { cantidad: cargos.length, total: euros(Math.abs(cargos.reduce((s, m) => s + m.importe, 0))) },
          },
          documentos: { cantidad: ((docsRes.data ?? []) as unknown[]).length },
        })
      }

      case 'consultar_documentos': {
        let consulta = supabase
          .from('documentos')
          .select('id, tipo, nombre, tamanoBytes, subidoEn')
          .eq('perfilId', perfilId)
          .order('subidoEn', { ascending: false })
          .limit(Number(args.limite ?? 10))
        if (typeof args.tipo === 'string' && args.tipo) consulta = consulta.eq('tipo', args.tipo)
        const { data, error } = await consulta
        if (error) return JSON.stringify({ ok: false, error: error.message })

        const documentos = (data ?? []).map(d => ({
          id: d.id,
          tipo: d.tipo,
          nombre: d.nombre,
          tamanoKb: d.tamanoBytes ? Math.round(d.tamanoBytes / 1024) : null,
          subidoEn: String(d.subidoEn).slice(0, 10),
        }))
        return JSON.stringify({ ok: true, total: documentos.length, documentos })
      }

      case 'leer_documento': {
        const documentoId = String(args.documentoId)
        const { data: doc } = await supabase
          .from('documentos')
          .select('id, tipo, nombre, url')
          .eq('id', documentoId)
          .eq('perfilId', perfilId)
          .maybeSingle()
        if (!doc) return JSON.stringify({ ok: false, error: 'Documento no encontrado' })

        // Mismas barreras que /api/fiscal/clasificar-documento:
        // URL del propio Supabase y carpeta = perfil activo (bucket privado)
        if (!esUrlStorageSegura(doc.url)) return JSON.stringify({ ok: false, error: 'URL de documento no permitida' })
        if (carpetaDeUrlStorage(doc.url) !== perfilId) return JSON.stringify({ ok: false, error: 'URL de documento no permitida' })

        const response = await fetch(await firmarUrlAdmin(doc.url))
        if (!response.ok) return JSON.stringify({ ok: false, error: 'No se ha podido descargar el documento' })
        const buffer = Buffer.from(await response.arrayBuffer())
        const texto = await extraerTextoPdfBuffer(buffer)

        if (texto.replace(/\s/g, '').length < 20) {
          return JSON.stringify({
            ok: false,
            error: `«${doc.nombre}» no tiene capa de texto (parece escaneado): léelo con el OCR de /herramientas/escanear-ticket o sube una foto legible`,
          })
        }

        const cortado = texto.length > 8000
        return JSON.stringify({
          ok: true,
          documento: { id: doc.id, tipo: doc.tipo, nombre: doc.nombre },
          truncado: cortado,
          texto: texto.slice(0, 8000),
          ...(cortado ? { aviso: 'Texto truncado a8.000 caracteres' } : {}),
        })
      }

      case 'crear_recordatorio': {
        const contenido = `${args.fecha} · ${args.titulo}${args.detalle ? ` — ${args.detalle}` : ''}`
        const id = crypto.randomUUID()
        const { error } = await supabase.from('notificaciones').insert({
          id,
          perfilId,
          tipo: 'recordatorio',
          contenido,
        })
        if (error) return JSON.stringify({ ok: false, error: error.message })
        // `id` permite deshacer (borrar la notificación)
        return JSON.stringify({ ok: true, id, mensaje: `Recordatorio creado: ${contenido}` })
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
          // para deshacer: devolver al estado anterior
          estadoAnterior: factura.estado,
        })
      }

      case 'crear_factura': {
        const anio = new Date().getFullYear()
        const { data: existentes, error: errNum } = await supabase
          .from('facturas')
          .select('numero')
          .eq('perfilId', perfilId)
          .like('numero', `F-${anio}-%`)
          .limit(1000)
        if (errNum) return JSON.stringify({ ok: false, error: errNum.message })
        const numero = generarSiguienteNumeroFactura((existentes ?? []).map(f => String(f.numero)))

        const tipo = String(args.tipo)
        const base = Math.round(Number(args.baseImponible) * 100)
        const iva = Number(args.iva)
        const total = args.total !== undefined
          ? Math.round(Number(args.total) * 100)
          : Math.round(base * (1 + iva / 100))
        const id = crypto.randomUUID()
        const ahora = new Date().toISOString()
        // Mediodía UTC para que el día no se desplace por la zona horaria
        const fechaEmision = new Date(`${String(args.fechaEmision)}T12:00:00.000Z`).toISOString()

        const { error } = await supabase.from('facturas').insert({
          id,
          perfilId,
          numero,
          tipo,
          emisorReceptor: String(args.emisorReceptor),
          nifContraparte: args.nifContraparte ? String(args.nifContraparte) : null,
          fechaEmision,
          fechaVencimiento: null,
          baseImponible: base,
          iva,
          total,
          estado: String(args.estado ?? 'pendiente'),
          descuentoPorcentaje: 0,
          categoriaGasto: null,
          notas: args.notas ? String(args.notas) : null,
          notasPrivadas: null,
          tags: null,
          deducible: tipo === 'gasto' ? true : null,
          moneda: 'EUR',
          tipoCambio: 1,
          pagosParciales: null,
          createdAt: ahora,
        })
        if (error) return JSON.stringify({ ok: false, error: error.message })

        return JSON.stringify({
          ok: true,
          mensaje: `Factura ${numero} creada (${tipo}) a ${args.emisorReceptor} por ${euros(total)} €`,
          factura: {
            id,
            numero,
            tipo,
            emisorReceptor: args.emisorReceptor,
            fechaEmision: String(args.fechaEmision),
            baseImponible: euros(base),
            iva,
            total: euros(total),
            estado: String(args.estado ?? 'pendiente'),
          },
        })
      }

      case 'conciliar_movimiento': {
        const movId = String(args.movimientoId)
        const facId = String(args.facturaId)
        const { data: mov } = await supabase
          .from('movimientos_banco')
          .select('id, conciliado, facturaId')
          .eq('id', movId)
          .eq('perfilId', perfilId)
          .maybeSingle()
        if (!mov) return JSON.stringify({ ok: false, error: 'Movimiento no encontrado' })
        const { data: fac } = await supabase
          .from('facturas')
          .select('id, numero, emisorReceptor')
          .eq('id', facId)
          .eq('perfilId', perfilId)
          .maybeSingle()
        if (!fac) return JSON.stringify({ ok: false, error: 'Factura no encontrada' })

        const { error } = await supabase
          .from('movimientos_banco')
          .update({ conciliado: true, facturaId: fac.id })
          .eq('id', mov.id)
          .eq('perfilId', perfilId)
        if (error) return JSON.stringify({ ok: false, error: error.message })

        return JSON.stringify({
          ok: true,
          mensaje: `Movimiento vinculado a la factura ${fac.numero} (${fac.emisorReceptor}): ya no se cuenta dos veces en el dashboard`,
          movimientoId: mov.id,
          facturaId: fac.id,
          // para deshacer: devolver el movimiento a como estaba
          anterior: { conciliado: mov.conciliado, facturaId: mov.facturaId ?? null },
        })
      }

      case 'enviar_factura_email': {
        const facId = String(args.facturaId)
        const email = String(args.email)
        const { data: fac } = await supabase
          .from('facturas')
          .select('id, numero, emisorReceptor, fechaEmision, baseImponible, iva, total, tipo')
          .eq('id', facId)
          .eq('perfilId', perfilId)
          .maybeSingle()
        if (!fac) return JSON.stringify({ ok: false, error: 'Factura no encontrada' })
        if (!process.env.RESEND_API_KEY) {
          return JSON.stringify({ ok: false, error: 'El envío de email no está configurado en este despliegue' })
        }

        const { Resend } = await import('resend')
        const resend = new Resend(process.env.RESEND_API_KEY)
        const titulo = fac.tipo === 'gasto' ? 'FACTURA RECIBIDA' : 'FACTURA EMITIDA'
        const html = `
<div style="font-family:system-ui,-apple-system,sans-serif;color:#1a1a1a;padding:32px;max-width:560px">
  <h1 style="font-size:24px;font-weight:800;margin:0 0 4px">${titulo}</h1>
  <p style="color:#6b7280;margin:0 0 24px">Nº ${escapeHtml(String(fac.numero))}</p>
  <table style="width:100%;border-collapse:collapse;font-size:14px">
    <tr><td style="padding:6px 0;color:#6b7280">${fac.tipo === 'gasto' ? 'Proveedor' : 'Cliente'}</td>
        <td style="padding:6px 0;text-align:right;font-weight:600">${escapeHtml(String(fac.emisorReceptor))}</td></tr>
    <tr><td style="padding:6px 0;color:#6b7280">Fecha</td>
        <td style="padding:6px 0;text-align:right">${String(fac.fechaEmision).slice(0, 10)}</td></tr>
    <tr><td style="padding:6px 0;color:#6b7280">Base</td>
        <td style="padding:6px 0;text-align:right">${euros(fac.baseImponible).toFixed(2)} €</td></tr>
    <tr><td style="padding:6px 0;color:#6b7280">IVA (${fac.iva}%)</td>
        <td style="padding:6px 0;text-align:right">${euros(Math.round(fac.baseImponible * (fac.iva / 100))).toFixed(2)} €</td></tr>
    <tr><td style="padding:10px 0;border-top:2px solid #1a1a1a;font-weight:800">TOTAL</td>
        <td style="padding:10px 0;border-top:2px solid #1a1a1a;text-align:right;font-weight:800">${euros(fac.total).toFixed(2)} €</td></tr>
  </table>
  <p style="color:#6b7280;font-size:12px;margin-top:24px">Enviado desde MantiGestor</p>
</div>`

        const { error } = await resend.emails.send({
          from: process.env.EMAIL_FROM || 'onboarding@resend.dev',
          to: [email],
          subject: `Factura ${fac.numero} — ${fac.emisorReceptor}`,
          html,
        })
        if (error) {
          return JSON.stringify({ ok: false, error: String((error as { message?: string }).message ?? 'Error enviando el email') })
        }
        return JSON.stringify({ ok: true, mensaje: `Factura ${fac.numero} enviada a ${email}` })
      }

      case 'generar_modelo': {
        const anyo = Number(args.anyo)
        const trimestre = Number(args.trimestre) as Trimestre
        const { modelos, regenerado } = await regenerarModelosPeriodo(supabase, perfilId, anyo, trimestre)
        return JSON.stringify({
          ok: true,
          mensaje: `${modelos.length} modelos ${regenerado ? 'regenerados' : 'generados'} del T${trimestre} de ${anyo}: ya los tienes en /fiscal`,
          regenerado,
          modelos: modelos.map(m => ({
            modelo: m.modelo,
            titulo: m.titulo,
            total: euros(m.totalCents),
            estado: m.estado,
          })),
        })
      }

      case 'crear_pago_recurrente': {
        const { count, error: errCount } = await supabase
          .from('facturas_recurrentes')
          .select('id', { count: 'exact', head: true })
          .eq('perfilId', perfilId)
        if (errCount) return JSON.stringify({ ok: false, error: errCount.message })

        const numero = `REC-${new Date().getFullYear()}-${String((count ?? 0) + 1).padStart(3, '0')}`
        const base = Math.round(Number(args.baseImponible) * 100)
        const id = crypto.randomUUID()
        const { error } = await supabase.from('facturas_recurrentes').insert({
          id,
          perfilId,
          tipo: String(args.tipo),
          numero,
          emisorReceptor: String(args.emisorReceptor),
          nifContraparte: args.nifContraparte ? String(args.nifContraparte) : null,
          concepto: args.concepto ? String(args.concepto) : null,
          baseImponible: base,
          iva: Number(args.iva),
          diaGeneracion: Math.trunc(Number(args.diaGeneracion)),
          activa: true,
          notas: args.notas ? String(args.notas) : null,
          createdAt: new Date().toISOString(),
        })
        if (error) return JSON.stringify({ ok: false, error: error.message })

        return JSON.stringify({
          ok: true,
          mensaje: `Pago recurrente programado (${numero}): ${args.tipo} de ${euros(base)} € a ${args.emisorReceptor} el día ${args.diaGeneracion} de cada mes`,
          recurrente: {
            id,
            numero,
            tipo: args.tipo,
            emisorReceptor: args.emisorReceptor,
            baseImponible: euros(base),
            iva: Number(args.iva),
            diaGeneracion: Number(args.diaGeneracion),
          },
        })
      }

      case 'consultar_duplicados': {
        const { data, error } = await supabase
          .from('facturas')
          .select('id, numero, emisorReceptor, total, fechaEmision, estado')
          .eq('perfilId', perfilId)
          .gte('fechaEmision', `${new Date().getFullYear() - 1}-01-01`)
          .order('fechaEmision', { ascending: false })
          .limit(500)
        if (error) return JSON.stringify({ ok: false, error: error.message })

        const pares = detectarDuplicados(
          (data ?? []).map(f => ({
            id: String(f.id),
            numero: String(f.numero),
            emisorReceptor: String(f.emisorReceptor),
            total: Number(f.total),
            fechaEmision: String(f.fechaEmision),
          }))
        )

        return JSON.stringify({
          ok: true,
          total: pares.length,
          nota: pares.length > 0
            ? 'Son candidatas a duplicado: ofrece ayudar a eliminar la repetida (borrar es una acción que el usuario debe confirmar)'
            : 'No he encontrado facturas duplicadas',
          duplicados: pares.map(p => ({
            factura1: { id: p.factura1.id, numero: p.factura1.numero, fecha: String(p.factura1.fechaEmision).slice(0, 10), total: euros(p.factura1.total) },
            factura2: { id: p.factura2.id, numero: p.factura2.numero, fecha: String(p.factura2.fechaEmision).slice(0, 10), total: euros(p.factura2.total) },
            razon: p.razon,
          })),
        })
      }

      case 'gestionar_preferencia': {
        const accion = String(args.accion)
        const pref = String(args.texto).trim().slice(0, 200)

        const { data } = await supabase
          .from('perfiles')
          .select('chatPreferencias')
          .eq('id', perfilId)
          .maybeSingle()

        let lista: string[] = []
        try {
          const json: unknown = JSON.parse(String(data?.chatPreferencias ?? '[]'))
          if (Array.isArray(json)) lista = json.filter((x): x is string => typeof x === 'string')
        } catch { /* sin preferencias previas */ }

        const antes = [...lista] // para poder deshacer

        if (accion === 'guardar') {
          if (lista.length >= 10) {
            return JSON.stringify({ ok: false, error: 'Ya hay10 preferencias guardadas; borra alguna antes de añadir otra' })
          }
          if (!lista.some(x => x.toLowerCase() === pref.toLowerCase())) lista.push(pref)
        } else {
          const antes = lista.length
          lista = lista.filter(x => !x.toLowerCase().includes(pref.toLowerCase()))
          if (lista.length === antes) {
            return JSON.stringify({ ok: false, error: 'No he encontrado ninguna preferencia con ese texto', preferencias: lista })
          }
        }

        const { error } = await supabase
          .from('perfiles')
          .update({ chatPreferencias: JSON.stringify(lista), updatedAt: new Date().toISOString() })
          .eq('id', perfilId)
        if (error) return JSON.stringify({ ok: false, error: error.message })

        return JSON.stringify({
          ok: true,
          mensaje: accion === 'guardar'
            ? `Preferencia guardada: «${pref}» (van${lista.length} en total)`
            : `Preferencia borrada; quedan${lista.length}`,
          preferencias: lista,
          // para deshacer: la lista anterior
          antes,
        })
      }

      default:
        return JSON.stringify({ ok: false, error: `Herramienta desconocida: ${nombre}` })
    }
  } catch (e) {
    return JSON.stringify({ ok: false, error: e instanceof Error ? e.message : 'Error inesperado' })
  }
}
