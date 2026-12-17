// Diagnóstico: comprueba que la cadena de IA emite tokens EN DIRECTO (streaming).
// Uso: pnpm --filter=web exec dotenv -e ../../.env.local -- tsx scripts/probar-streaming.ts
import { cadenaIA, pedirIACorriendo } from '../lib/ia'

async function main() {
  const cadena = cadenaIA()
  console.log('cadena:', cadena.map(p => `${p.slot} (${p.formato})`).join(' → ') || 'SIN PROVEEDORES')

  const inicio = Date.now()
  let tokens = 0
  let primerTokenMs = 0

  const r = await pedirIACorriendo(
    {
      sistema: 'Responde en español, en una sola línea muy corta.',
      mensajes: [{ rol: 'user', contenido: 'Di hola' }],
      maxTokens: 60,
    },
    t => {
      tokens++
      if (primerTokenMs === 0) primerTokenMs = Date.now() - inicio
      process.stdout.write(t)
    },
  )

  console.log('\n---')
  console.log('proveedor:', r?.proveedor ?? 'NINGUNO', '· truncado:', r?.truncado, '· parcial:', r?.parcial ?? false)
  console.log('tokens:', tokens, '·1er token:', `${primerTokenMs} ms`, '· total:', `${Date.now() - inicio} ms`)
}

main().catch(e => {
  console.error('ERROR', e)
  process.exitCode = 1
})
