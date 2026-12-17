// Diagnóstico: comprueba el function calling de la cadena en vivo
// (ronda A pide herramientas → se ejecutan → ronda B responde con los datos).
// Uso: pnpm --filter=web exec dotenv -e ../../.env.local -- tsx scripts/probar-herramientas.ts
import { pedirIACorriendo, type MensajeIA } from '../lib/ia'
import { HERRAMIENTAS } from '../lib/ia-herramientas'

const SISTEMA =
  'Eres el asistente de MantiGestor. Usa las herramientas disponibles para consultar datos reales del usuario; no inventes cifras.'

async function main() {
  const mensajes: MensajeIA[] = [
    { rol: 'user', contenido: '¿Cuántas facturas tengo este año? Consulta mis datos reales antes de responder.' },
  ]

  let texto = ''
  const rondaA = await pedirIACorriendo(
    { sistema: SISTEMA, mensajes, herramientas: HERRAMIENTAS },
    t => { texto += t; process.stdout.write(t) }
  )
  console.log('\n--- ronda A →', rondaA)

  if (!rondaA?.toolCalls?.length) {
    console.log('(el modelo no pidió herramientas: respondió directo)')
    return
  }

  // Ronda B: resultados simulados (para no necesitar BD en el diagnóstico)
  const mensajesB: MensajeIA[] = [
    ...mensajes,
    { rol: 'assistant', contenido: texto, toolCalls: rondaA.toolCalls },
  ]
  for (const llamada of rondaA.toolCalls) {
    console.log(`\n[tool] ${llamada.nombre}(${llamada.argumentos})`)
    mensajesB.push({
      rol: 'tool',
      toolCallId: llamada.id,
      contenido: JSON.stringify({ ok: true, total: 2, facturas: [{ numero: '2026/1', total: 121 }, { numero: '2026/2', total: 57.75 }] }),
    })
  }

  let texto2 = ''
  const rondaB = await pedirIACorriendo(
    { sistema: SISTEMA, mensajes: mensajesB },
    t => { texto2 += t; process.stdout.write(t) }
  )
  console.log('\n--- ronda B →', rondaB)
}

main().catch(e => {
  console.error('ERROR', e)
  process.exitCode = 1
})
