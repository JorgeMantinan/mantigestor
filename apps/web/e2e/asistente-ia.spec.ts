import { test, expect } from '@playwright/test'

// ============================================================
// E2E del ASISTENTE (#21)
//
// Dos bloques:
// 1) Contrato de la API (siempre se ejecuta): sin sesión →401 en las tres
//    superficies del chat (preguntar, valorar y borrar historial).
// 2) Flujo de UI completo (condicional): requiere credenciales reales
//    E2E_EMAIL / E2E_PASSWORD porque el layout valida la sesión contra
//    Supabase. La respuesta del asistente se MOCKEA en el navegador para
//    que la prueba sea determinista y no cueste una llamada de IA.
// ============================================================

const EMAIL = process.env.E2E_EMAIL
const PASSWORD = process.env.E2E_PASSWORD
const CON_CREDENCIALES = Boolean(EMAIL && PASSWORD)

test.describe('API del asistente — contrato de sesión', () => {
  test('POST /api/ai/chat sin sesión →401', async ({ request }) => {
    const res = await request.post('/api/ai/chat', {
      data: { mensaje: 'hola', stream: true },
    })
    expect(res.status()).toBe(401)
  })

  test('POST /api/ai/feedback sin sesión →401', async ({ request }) => {
    const res = await request.post('/api/ai/feedback', {
      data: { mensajeId: 'x', valor: 'util' },
    })
    expect(res.status()).toBe(401)
  })

  test('DELETE /api/ai/chat sin sesión →401', async ({ request }) => {
    const res = await request.delete('/api/ai/chat')
    expect(res.status()).toBe(401)
  })
})

test.describe('Asistente — flujo de UI', () => {
  test.beforeEach(() => {
    test.skip(!CON_CREDENCIALES, 'Faltan E2E_EMAIL / E2E_PASSWORD (se omite el E2E de UI)')
  })

  test('pregunta → respuesta en directo con ruta clicable, badge, chips y 👍', async ({ page }) => {
    //── mocks de navegador: nada de IA real ni de llamadas al azar ──
    await page.route('**/api/ia/estado', route => route.fulfill({
      json: { pagaPrimeroDisponible: false, metricas: [], uso: null, feedback: { util: 0, noUtil: 0 } },
    }))

    let peticionesChat = 0
    let borrarLlamado = false
    await page.route('**/api/ai/chat', route => {
      // DELETE = borrar historial (#22); POST = preguntar
      if (route.request().method() === 'DELETE') {
        borrarLlamado = true
        return route.fulfill({ json: { ok: true, mensajes: 1 } })
      }
      peticionesChat++
      const cuerpo =
        'data: {"token":"Ve a "}\n\n' +
        'data: {"token":"/gestoria/facturas/nueva"}\n\n' +
        'data: {"token":" para crearla."}\n\n' +
        `data: {"fin":true,"respuesta":"Ve a /gestoria/facturas/nueva para crearla.","proveedor":"cloudflare","truncado":false,"parcial":false,"sugerencias":["¿Qué facturas tengo pendientes?","¿Cómo escaneo un ticket?"],"mensajeId":"msg-e2e-1"}\n\n`
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        body: cuerpo,
      })
    })

    let feedbackRecibido = false
    await page.route('**/api/ai/feedback', route => {
      feedbackRecibido = true
      return route.fulfill({ json: { ok: true, valor: 'util' } })
    })

    //── login real (sesión válida para el layout del dashboard) ──
    await page.goto('/login')
    await page.getByLabel('Email').fill(EMAIL!)
    await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD!)
    await page.getByRole('button', { name: /iniciar sesión/i }).click()
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 })

    //── abrir el chat flotante y preguntar ──
    await page.getByRole('button', { name: 'Abrir chat contextual' }).click()
    const caja = page.getByPlaceholder('Escribe tu pregunta...')
    await expect(caja).toBeVisible()
    await caja.fill('¿Dónde creo una factura?')
    await caja.press('Enter')

    // Respuesta (mockeada, pero con el mismo contrato que el servidor real)
    await expect(page.getByRole('link', { name: '/gestoria/facturas/nueva' })).toBeVisible({ timeout: 15000 })
    await expect(page.getByText('CLOUDFLARE')).toBeVisible()
    await expect(peticionesChat).toBe(1)

    // Chips de seguimiento (#12) y valoración (#18)
    const chip = page.getByRole('button', { name: '¿Qué facturas tengo pendientes?' })
    await expect(chip).toBeVisible()
    await page.getByRole('button', { name: 'La respuesta ha sido útil' }).click()
    await expect.poll(() => feedbackRecibido).toBe(true)

    // El chip lanza una segunda pregunta
    await chip.click()
    await expect.poll(() => peticionesChat).toBe(2)

    // Borrar historial (#22): dos clics (confirmación) y se llama al DELETE
    await page.getByRole('button', { name: 'Limpiar historial' }).click()
    await page.getByRole('button', { name: /¿Seguro\?/ }).click()
    await expect.poll(() => borrarLlamado).toBe(true)
    await expect(page.getByText('Ve a /gestoria/facturas/nueva para crearla.')).toHaveCount(0)
  })

  test('avisa cuando la respuesta se corta por tokens', async ({ page }) => {
    await page.route('**/api/ia/estado', route => route.fulfill({
      json: { pagaPrimeroDisponible: false, metricas: [], uso: null, feedback: { util: 0, noUtil: 0 } },
    }))
    await page.route('**/api/ai/chat', route => route.fulfill({
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      body:
        'data: {"token":"Respuesta incompleta"}\n\n' +
        'data: {"fin":true,"respuesta":"Respuesta incompleta","proveedor":"gratis","truncado":true,"parcial":false,"sugerencias":[]}\n\n',
    }))

    await page.goto('/login')
    await page.getByLabel('Email').fill(EMAIL!)
    await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD!)
    await page.getByRole('button', { name: /iniciar sesión/i }).click()
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 })

    await page.getByRole('button', { name: 'Abrir chat contextual' }).click()
    const caja = page.getByPlaceholder('Escribe tu pregunta...')
    await caja.fill('Algo largo')
    await caja.press('Enter')

    await expect(page.getByText(/Respuesta cortada por el límite de tokens/)).toBeVisible({ timeout: 15000 })
  })
})
