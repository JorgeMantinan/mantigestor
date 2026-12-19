// Diagnóstico: comprueba que el modelo termina con la línea SUGERENCIAS
// y que extraerSugerencias la separa bien (preguntas de seguimiento #12).
// Uso: pnpm --filter=web exec dotenv -e ../../.env.local -- tsx scripts/probar-sugerencias.ts
import { pedirIA } from '../lib/ia'
import { promptSistemaIA, extraerSugerencias } from '../lib/guia-app'

async function main() {
  const r = await pedirIA({
    sistema: promptSistemaIA('fiscal', {
      resumen: '- Perfil: autonomo · facturas 2026:3 ingresos por1.200 € y2 gastos por400 €',
    }),
    mensajes: [{ rol: 'user', contenido: '¿Cuándo tengo que presentar el303 y qué necesito?' }],
    maxTokens: 900,
    modeloChat: true,
  })

  if (!r) {
    console.log('NINGÚN PROVEEDOR RESPONDIÓ')
    return
  }

  console.log('\n===== RESPUESTA CRUDA =====')
  console.log(r.texto)
  console.log('\n===== TRAS PARSEAR =====')
  const { respuesta, sugerencias } = extraerSugerencias(r.texto)
  console.log(respuesta)
  console.log('\nSugerencias:', JSON.stringify(sugerencias, null, 2))
  console.log('proveedor:', r.proveedor, '· truncado:', r.truncado)
}

main().catch(e => {
  console.error('ERROR', e)
  process.exitCode = 1
})
