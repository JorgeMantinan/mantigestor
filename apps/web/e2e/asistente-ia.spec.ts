import { test, expect, type Page } from '@playwright/test'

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

/** Login real (el layout del dashboard valida la sesión contra Supabase) */
async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(EMAIL!)
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD!)
  await page.getByRole('button', { name: /iniciar sesión/i }).click()
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 })
}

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

    await login(page)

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

    await login(page)

    await page.getByRole('button', { name: 'Abrir chat contextual' }).click()
    const caja = page.getByPlaceholder('Escribe tu pregunta...')
    await caja.fill('Algo largo')
    await caja.press('Enter')

    await expect(page.getByText(/Respuesta cortada por el límite de tokens/)).toBeVisible({ timeout: 15000 })
  })

  test('acción → tarjeta de confirmación → Ejecutar envía confirmarAccion', async ({ page }) => {
    await page.route('**/api/ia/estado', route => route.fulfill({
      json: { pagaPrimeroDisponible: false, admin: false },
    }))

    const peticiones: unknown[] = []
    await page.route('**/api/ai/chat', route => {
      if (route.request().method() === 'DELETE') return route.fulfill({ json: { ok: true, mensajes: 0 } })
      peticiones.push(route.request().postDataJSON())

      //1ª llamada: el asistente pide crear una factura (nunca se ejecuta sola)
      if (peticiones.length === 1) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            respuesta: 'Voy a crearla.',
            proveedor: 'cloudflare',
            truncado: false,
            sugerencias: [],
            requiereConfirmacion: true,
            accion: {
              herramienta: 'crear_factura',
              argumentos: { tipo: 'gasto', emisorReceptor: 'ACME SL', fechaEmision: '2026-12-01', baseImponible: 100, iva: 21 },
              descripcion: 'Crear factura de gasto de 121 € a ACME SL',
            },
          }),
        })
      }
      //2ª llamada: confirmada → respuesta normal
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        body:
          'data: {"token":"Factura F-2026-001 creada."}\n\n' +
          'data: {"fin":true,"respuesta":"Factura F-2026-001 creada.","proveedor":"cloudflare","truncado":false,"parcial":false,"sugerencias":[]}\n\n',
      })
    })

    await login(page)
    await page.getByRole('button', { name: 'Abrir chat contextual' }).click()
    const caja = page.getByPlaceholder('Escribe tu pregunta...')
    await caja.fill('Crea una factura de gasto a ACME SL por100 € más IVA')
    await caja.press('Enter')

    // Tarjeta de confirmación con lo que quiere hacer
    await expect(page.getByText('El asistente quiere:')).toBeVisible({ timeout: 15000 })
    await expect(page.getByText('Crear factura de gasto de 121 € a ACME SL')).toBeVisible()

    // Ejecutar →2ª petición CON la acción confirmada
    await page.getByRole('button', { name: 'Ejecutar' }).click()
    await expect(page.getByText('Factura F-2026-001 creada.')).toBeVisible({ timeout: 15000 })

    expect(peticiones).toHaveLength(2)
    const segunda = peticiones[1] as { confirmarAccion?: { herramienta: string; argumentos: Record<string, unknown> } }
    expect(segunda.confirmarAccion?.herramienta).toBe('crear_factura')
    expect(segunda.confirmarAccion?.argumentos).toMatchObject({ tipo: 'gasto', emisorReceptor: 'ACME SL' })
  })

  test('acción → Cancelar avisa al asistente y NO ejecuta nada', async ({ page }) => {
    await page.route('**/api/ia/estado', route => route.fulfill({
      json: { pagaPrimeroDisponible: false, admin: false },
    }))

    const peticiones: unknown[] = []
    await page.route('**/api/ai/chat', route => {
      if (route.request().method() === 'DELETE') return route.fulfill({ json: { ok: true, mensajes: 0 } })
      peticiones.push(route.request().postDataJSON())

      if (peticiones.length === 1) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            respuesta: 'Voy a marcarla como pagada.',
            proveedor: 'cloudflare',
            truncado: false,
            sugerencias: [],
            requiereConfirmacion: true,
            accion: {
              herramienta: 'marcar_factura_pagada',
              argumentos: { numero: '2026/15', buscar: 'ACME' },
              descripcion: 'Marcar la factura 2026/15 (ACME) como pagada',
            },
          }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        body:
          'data: {"token":"Entendido, no la marco."}\n\n' +
          'data: {"fin":true,"respuesta":"Entendido, no la marco.","proveedor":"cloudflare","truncado":false,"parcial":false,"sugerencias":[]}\n\n',
      })
    })

    await login(page)
    await page.getByRole('button', { name: 'Abrir chat contextual' }).click()
    const caja = page.getByPlaceholder('Escribe tu pregunta...')
    await caja.fill('Marca como pagada la factura2026/15 de ACME')
    await caja.press('Enter')

    await expect(page.getByText('El asistente quiere:')).toBeVisible({ timeout: 15000 })
    await page.getByRole('button', { name: 'Cancelar' }).click()

    // El asistente recibe el aviso de cancelación y NO hay confirmarAccion
    await expect(page.getByText('Entendido, no la marco.')).toBeVisible({ timeout: 15000 })
    await expect(page.getByText('El asistente quiere:')).toHaveCount(0)

    expect(peticiones).toHaveLength(2)
    const segunda = peticiones[1] as { mensaje: string; confirmarAccion?: unknown }
    expect(segunda.mensaje).toContain('cancelado')
    expect(segunda.confirmarAccion).toBeUndefined()
  })
})
