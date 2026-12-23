// ============================================================
// TEXTO PLANO PARA EL CHAT (#z5 — "que se entienda sin asteriscos")
//
// El chat pinta la respuesta TAL CUAL (sin renderizar Markdown), así que
// los `**`, los `#` y los enlaces `[x](/y)` que manda el modelo se ven
// literal y estorban a la lectura. Aquí se quitan SOLO los símbolos: el
// contenido, las cifras y las rutas se conservan intactas.
//
// Se aplica al pintar (tanto el widget como /ai y el historial guardado),
// no al guardar: en la BD queda el texto original.
//
// Cuidado con lo que NO se toca:
// · `IA_PAGA_PRECIO_EUR_MILLON` → guiones bajos SUELTOS se conservan.
// · `2 * 3 * 4` o fechas `10/2026` → sin negritas envolventes, no se toca.
// · Los `**` mal cerrados se dejan como están (no se inventa cierre).
// ============================================================

/** Quita el marcado Markdown que el chat mostraría como texto literal. */
export function textoPlano(texto: string): string {
  return texto
    // [enlace](/ruta) → enlace (/ruta): se lee mejor y la ruta sigue clickeable
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, '$1 ($2)')
    // **negrita** y ***negrita en cursiva*** → solo el texto
    .replace(/\*{2,3}([^*\n]+)\*{2,3}/g, '$1')
    // __negrita__ → negrita (doble guion bajo SIEMPRE, nunca el suelto:
    // los sueltos forman nombres de env y de columna)
    .replace(/__([^_\n]+)__/g, '$1')
    // `código` → código (se pierde el formato, no el contenido)
    .replace(/`([^`\n]+)`/g, '$1')
    // ### Título → Título (los # literales del texto no se tocan)
    .replace(/^#{1,6}\s+/gm, '')
}
