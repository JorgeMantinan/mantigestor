// ============================================================
// EVENTO "PREGUNTAR AL ASISTENTE" (#z2)
//
// La búsqueda global (Ctrl+K) no debe acoplar al widget: solo lanza un
// evento en la ventana y quien quiera (ContextualChat) lo escucha, abre
// el chat y manda la pregunta.
// ============================================================

export const EVENTO_PREGUNTAR = 'mantigestor:preguntar'

/** Abre el chat flotante y manda `texto` como pregunta. */
export function preguntarAlAsistente(texto: string): void {
  if (typeof window === 'undefined' || !texto.trim()) return
  window.dispatchEvent(new CustomEvent(EVENTO_PREGUNTAR, { detail: { texto: texto.trim() } }))
}

/** Se suscribe a las preguntas llegadas desde fuera (devuelve el cleanup). */
export function escucharPreguntas(cb: (texto: string) => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const manejador = (evento: Event) => {
    const texto = (evento as CustomEvent<{ texto?: unknown }>).detail?.texto
    if (typeof texto === 'string' && texto.trim()) cb(texto.trim())
  }
  window.addEventListener(EVENTO_PREGUNTAR, manejador)
  return () => window.removeEventListener(EVENTO_PREGUNTAR, manejador)
}
