// ============================================================
// ESQUEMAS DE EXPORTAR/IMPORTAR CONFIGURACIÓN (#u)
//
// Puro y testeable fuera de la route (los exports extra en una route.ts
// rompen los tipos generados por Next).
//
// La clave de seguridad está aquí: `COLUMNAS_PERMITIDAS` es la lista
// BLANCA de columnas que se pueden importar. Identidad (id, userId,
// email), suscripción y facturas NUNCA viajan en un JSON de configuración.
// ============================================================

import { z } from 'zod'

export const PerfilConfigSchema = z.object({
  comunidadFiscal: z.string().max(80).nullable().optional(),
  perfilFiscal: z.enum(['autonomo', 'sociedad', 'empleado', 'alquilador']).nullable().optional(),
  empresas: z.string().max(10000).nullable().optional(),
  monedaPorDefecto: z.string().max(10).nullable().optional(),
  idiomaFactura: z.string().max(10).nullable().optional(),
  notasPie: z.string().max(5000).nullable().optional(),
  cuentasBancarias: z.string().max(20000).nullable().optional(),
  chatPreferencias: z.string().max(5000).nullable().optional(),
})

export const PreferenciaNotifSchema = z.object({
  canal: z.enum(['in_app', 'email']),
  categoria: z.string().max(30),
  diasAntelacion: z.number().int().min(0).max(365),
  activo: z.boolean(),
})

export const ImportSchema = z.object({
  version: z.number().optional(),
  datos: z.object({
    perfil: PerfilConfigSchema.partial().optional(),
    preferenciasNotificaciones: z.array(PreferenciaNotifSchema).max(50).optional(),
  }),
})

/** Columnas que SÍ se importan (el resto jamás se toca) */
export const COLUMNAS_PERMITIDAS = Object.keys(PerfilConfigSchema.shape)

/** Columnas prohibidas explícitas (para el test de seguridad) */
export const COLUMNAS_PROHIBIDAS = [
  'id', 'userId', 'email', 'nombre', 'nif', 'createdAt', 'updatedAt',
  'logoBase64', 'firmaBase64', 'chatResumen', 'chatResumenHasta',
]
