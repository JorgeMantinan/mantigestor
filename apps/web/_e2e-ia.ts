// Diagnóstico temporal: prueba END-TO-END en producción del fallback de IA.
// Crea un usuario temporal con perfil + suscripción PRO, llama a /api/ocr-image
// con el ticket5 (que Tesseract no lee) y limpia todo al terminar.
import fs from 'node:fs'

const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL!
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY!
const REF = new URL(URL_SB).hostname.split('.')[0]!
const PROD = 'https://mantigestor.vercel.app/api/ocr-image'

async function j(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init)
}

async function main() {
  const email = `ia-e2e-${Date.now()}@example.com`
  const password = 'TestIa12345!'

  //1) usuario temporal
  const creacion = await j(`${URL_SB}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
    body: JSON.stringify({ email, password, email_confirm: true }),
  })
  if (!creacion.ok) throw new Error(`crear usuario: ${creacion.status} ${await creacion.text()}`)
  const usuario = await creacion.json() as { id: string }
  console.log('1) usuario temporal', usuario.id)

  const now = new Date().toISOString()
  const fin = new Date(Date.now() + 30 * 86400_000).toISOString()
  const perfilId = usuario.id
  const cabeceras = { 'Content-Type': 'application/json', apikey: SERVICE, Authorization: `Bearer ${SERVICE}` }

  //2) perfil (requiere resolvePerfilActivo)3) suscripción PRO activa (gate)
  const perfil = await j(`${URL_SB}/rest/v1/perfiles`, {
    method: 'POST',
    headers: { ...cabeceras, Prefer: 'return=minimal' },
    body: JSON.stringify({ id: perfilId, userId: usuario.id, email, nombre: 'IA E2E', nif: '00000000A', createdAt: now, updatedAt: now }),
  })
  if (!perfil.ok) throw new Error(`crear perfil: ${perfil.status} ${await perfil.text()}`)

  const suscripcion = await j(`${URL_SB}/rest/v1/suscripciones`, {
    method: 'POST',
    headers: { ...cabeceras, Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: crypto.randomUUID(), perfilId, tier: 'PRO', provider: 'stripe',
      providerSubscriptionId: `e2e-${Date.now()}`, estado: 'active',
      currentPeriodStart: now, currentPeriodEnd: fin, createdAt: now,
    }),
  })
  if (!suscripcion.ok) throw new Error(`crear suscripción: ${suscripcion.status} ${await suscripcion.text()}`)
  console.log('2) perfil + suscripción PRO creados')

  //4) sesión
  const login = await j(`${URL_SB}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` },
    body: JSON.stringify({ email, password }),
  })
  if (!login.ok) throw new Error(`login: ${login.status} ${await login.text()}`)
  const sesion = await login.json() as Record<string, unknown>
  const cookie = `sb-${REF}-auth-token=base64-${Buffer.from(JSON.stringify(sesion)).toString('base64url')}`
  console.log('3) sesión ok')

  //5) llamada real a producción con el ticket5 (Tesseract no lo lee)
  const dataUrl = 'data:image/jpeg;base64,' + fs.readFileSync('C:/web2026/test-tickets/ticket5.jpg').toString('base64')
  const t0 = Date.now()
  const res = await fetch(PROD, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ image: dataUrl }),
    signal: AbortSignal.timeout(150_000),
  })
  const texto = await res.text()
  console.log(`\n4) POST /api/ocr-image → ${res.status} en ${Date.now() - t0} ms`)
  try {
    const json = JSON.parse(texto) as Record<string, unknown>
    const { numero, emisorReceptor, fechaEmision, baseImponible, iva, total, importePagado, fuente, lineas } = json
    console.log(JSON.stringify({ fuente, emisorReceptor, fechaEmision, baseImponible, iva, total, importePagado, numero, lineas: (lineas as unknown[])?.length }, null, 2))
  } catch {
    console.log('body:', texto.slice(0, 500))
  }

  //6) limpieza
  await j(`${URL_SB}/rest/v1/suscripciones?perfilId=eq.${perfilId}`, { method: 'DELETE', headers: cabeceras })
  await j(`${URL_SB}/rest/v1/perfiles?id=eq.${perfilId}`, { method: 'DELETE', headers: cabeceras })
  const borrado = await j(`${URL_SB}/auth/v1/admin/users/${usuario.id}`, { method: 'DELETE', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } })
  console.log('5) limpieza: usuario borrado =', borrado.ok)
}

main().catch(e => { console.error('ERROR:', e.message); process.exit(1) })
