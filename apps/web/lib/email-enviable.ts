/**
 * ¿Se puede enviar un email a esta dirección?
 * Se rechazan los dominios de prueba/reservados (RFC2606: .test, .local,
 * .invalid, example.com…, localhost): no existen, rebotarían y dañarían la
 * reputación del remitente (Resend marca el dominio). Compartido por todos
 * los crons que envían correo.
 */
export function esEmailEnviable(email: string | null | undefined): boolean {
  if (!email) return false
  const dominio = email.trim().split('@').pop()?.toLowerCase() ?? ''
  // Sin punto no es un dominio real (user@localhost, user@local, "no-email")
  if (!dominio.includes('.')) return false
  const ultimaEtiqueta = dominio.split('.').pop() ?? ''
  if (['test', 'local', 'invalid', 'example', 'localhost'].includes(ultimaEtiqueta)) return false
  if (dominio.startsWith('example.') || dominio.endsWith('.localhost')) return false
  return true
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
