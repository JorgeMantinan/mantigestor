// ============================================================
// DECISIONES DE ENVÍO DE EMAIL (crons)
//
// · esEmailEnviable: dominios de prueba/reservados NO se envían (rebotarían
//   y dañarían la reputación del remitente). Cubre también las cuentas de
//   testing del proyecto: DEMO_EMAIL (`demo@mantigestor.local`) y las de E2E
//   (`…@test.mantigestor.dev`), que así quedan fuera de TODOS los crons.
//   La env `EMAILS_DE_PRUEBA` (coma-separated) permite recibir de todas
//   formas en una bandeja real para probar plantillas.
// · puedeEnviarResumen: respeta las preferencias de notificación del usuario.
// ============================================================

/** Etiquetas de dominio reservadas por la RFC2606 o típicas de testing */
const ETIQUETAS_PROHIBIDAS = ['test', 'local', 'invalid', 'example', 'localhost']

/** Emails que SIEMPRE reciben, aunque su dominio sea de prueba (testing) */
function emailsDePrueba(): string[] {
  return (process.env.EMAILS_DE_PRUEBA ?? '')
    .split(',')
    .map(x => x.trim().toLowerCase())
    .filter(Boolean)
}

/**
 * ¿Se puede enviar un email a esta dirección?
 * Reglas (en orden):
 * 1. Lista blanca `EMAILS_DE_PRUEBA` → siempre sí.
 * 2. Sin '@' o dominio sin punto → no (user@localhost, "no-email").
 * 3. Cualquier etiqueta del dominio reservada (test, local, invalid,
 *    example, localhost) → no. Cubre `foo.test`, `demo@mantigestor.local`,
 *    `example.com` y `e2e-…@test.mantigestor.dev`.
 */
export function esEmailEnviable(email: string | null | undefined): boolean {
  if (!email) return false
  const limpio = email.trim().toLowerCase()
  if (emailsDePrueba().includes(limpio)) return true

  const dominio = limpio.split('@').pop() ?? ''
  if (!limpio.includes('@') || !dominio.includes('.')) return false

  const etiquetas = dominio.split('.')
  return !etiquetas.some(l => ETIQUETAS_PROHIBIDAS.includes(l))
}

export interface PreferenciaNotificacion {
  canal: string
  categoria: string
  activo: boolean
}

/**
 * ¿Se le envía un correo de resumen/aviso a este perfil?
 * · Preferencia explícita de "todos" por email → esa manda.
 * · Si solo tiene canales in-app configurados, se respeta (no se insiste).
 * · Sin preferencias → se envía por defecto (como el resto de crons).
 */
export function puedeEnviarResumen(preferencias: PreferenciaNotificacion[]): boolean {
  const general = preferencias.find(p => p.categoria === 'todos' && p.canal === 'email')
  if (general) return general.activo
  if (preferencias.length > 0 && preferencias.every(p => p.canal === 'in_app')) return false
  return true
}
