// Diagnóstico de la cadena de IA y de los errores de la app (#z1/#z4).
// Uso: pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/diagnostico-ia.ts
//
// Responde a preguntas del tipo: ¿está fallando un proveedor?, ¿cuánto se
// usa el chat de verdad?, ¿qué errores ha capturado el panel? Los datos
// salen de `ia_metricas` (histórico de llamadas) y `app_errores`.
import { Client } from 'pg'

const url = process.env.DIRECT_URL || process.env.DATABASE_URL
if (!url) { console.error('Falta DATABASE_URL (o DIRECT_URL) en el entorno'); process.exit(1) }

const CONSULTAS: { titulo: string; sql: string }[] = [
  {
    titulo: 'Llamadas por slot (últimos30 días): ¿falla alguno?',
    sql: `SELECT slot,
                 count(*) AS llamadas,
                 count(*) FILTER (WHERE ok) AS ok,
                 count(*) FILTER (WHERE NOT ok) AS fallos,
                 round(avg(ms) FILTER (WHERE ok)) AS ms_medio,
                 sum(tokens) AS tokens,
                 min("creadoEn") AS primera,
                 max("creadoEn") AS ultima
          FROM ia_metricas
          WHERE "creadoEn" > now() - interval '30 days'
          GROUP BY slot ORDER BY llamadas DESC`,
  },
  {
    titulo: 'Últimas25 llamadas (hora, latencia, tokens, error)',
    sql: `SELECT slot, "creadoEn" AS cuando, ms, tokens, ok, error
          FROM ia_metricas ORDER BY "creadoEn" DESC LIMIT 25`,
  },
  {
    titulo: 'Errores por slot y tipo (últimos30 días)',
    sql: `SELECT slot, error, count(*) AS veces, max("creadoEn") AS ultimo
          FROM ia_metricas
          WHERE "creadoEn" > now() - interval '30 days' AND NOT ok
          GROUP BY slot, error ORDER BY veces DESC LIMIT 20`,
  },
  {
    titulo: 'Uso real del chat (mensajes en30 días)',
    sql: `SELECT count(*) AS mensajes,
                 count(*) FILTER (WHERE rol = 'user') AS preguntas,
                 max("creadoEn") AS ultimo
          FROM chat_historial WHERE "creadoEn" > now() - interval '30 days'`,
  },
  {
    titulo: 'Latidos de crons: ¿siguen corriendo? (el panel usa lo mismo)',
    sql: `SELECT ruta, max("creadoEn") AS ultimo_latido,
                 round(EXTRACT(EPOCH FROM (now() - max("creadoEn"))) / 3600, 1) AS horas_desde
          FROM cron_heartbeats GROUP BY ruta ORDER BY ultimo_latido DESC`,
  },
  {
    titulo: 'Errores de la app capturados por el panel (#z1)',
    sql: `SELECT ruta, contexto, count(*) AS veces, max("creadoEn") AS ultimo,
                 max(left(mensaje, 120)) AS ultimo_mensaje
          FROM app_errores GROUP BY ruta, contexto ORDER BY ultimo DESC LIMIT 10`,
  },
]

async function main() {
  const client = new Client({ connectionString: url })
  await client.connect()
  try {
    for (const c of CONSULTAS) {
      const { rows } = await client.query(c.sql)
      console.log(`\n=== ${c.titulo} ===`)
      if (rows.length === 0) { console.log('(sin datos)'); continue }
      console.table(rows)
    }
  } finally {
    await client.end()
  }
}

main().catch(e => { console.error('ERROR:', e.message ?? e); process.exit(1) })
