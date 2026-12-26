// Comprueba si los3 crons latieron tras el disparo manual.
import { Client } from 'pg'

const url = process.env.DIRECT_URL || process.env.DATABASE_URL
if (!url) { console.error('Falta DATABASE_URL'); process.exit(1) }

async function main() {
  const client = new Client({ connectionString: url })
  await client.connect()
  try {
    const { rows } = await client.query(
      `SELECT ruta, max("creadoEn") AS ultimo_latido FROM cron_heartbeats
       WHERE ruta IN ('/api/cron/recordatorios-plazos', '/api/cron/push-notifications', '/api/cron/resumen-diario', '/api/cron/purgar-chat')
       GROUP BY ruta ORDER BY ruta`
    )
    console.log('Latidos de los3 crons problemáticos:')
    if (rows.length === 0) console.log('  (NINGUNO: siguen sin latir)')
    else console.table(rows)

    const { rows: total } = await client.query(
      `SELECT count(DISTINCT ruta) AS rutas_con_latido FROM cron_heartbeats`
    )
    console.log(`\nRutas distintas con latido: ${total[0].rutas_con_latido} /14`)

    const { rows: errores } = await client.query(
      `SELECT ruta, contexto, mensaje, "creadoEn" FROM app_errores WHERE "creadoEn" > now() - interval '10 minutes'`
    )
    console.log('\nErrores nuevos en los últimos10 minutos:')
    if (errores.length === 0) console.log('  (ninguno)'); else console.table(errores)
  } finally {
    await client.end()
  }
}

main().catch(e => { console.error('ERROR:', e.message ?? e); process.exit(1) })
