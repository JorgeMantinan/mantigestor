import { test, expect, type Page } from '@playwright/test'

// ============================================================
// E2E del flujo de CONFIGURACIÓN (#y): exportar → importar → verificar.
// Usa credenciales reales (el layout valida la sesión contra Supabase);
// sin E2E_EMAIL / E2E_PASSWORD se omite.
// ============================================================

const EMAIL = process.env.E2E_EMAIL
const PASSWORD = process.env.E2E_PASSWORD

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(EMAIL!)
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD!)
  await page.getByRole('button', { name: /iniciar sesión/i }).click()
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 })
}

test.describe('Ajustes — exportar/importar configuración', () => {
  test.beforeEach(() => {
    test.skip(!EMAIL || !PASSWORD, 'Faltan E2E_EMAIL / E2E_PASSWORD (se omite el E2E de UI)')
  })

  test('descarga el JSON de configuración y lo vuelve a importar', async ({ page }) => {
    await login(page)
    await page.goto('/ajustes')

    //1. Exportar: se descarga un JSON con el nombre esperado
    const [descarga] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar JSON' }).click(),
    ])
    expect(descarga.suggestedFilename()).toMatch(/^mantigestor-configuracion-\d{4}-\d{2}-\d{2}\.json$/)
    const ruta = await descarga.path()
    expect(ruta).toBeTruthy()

    //2. Importar ese mismo fichero
    const [selector] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Importar JSON' }).click(),
    ])
    await selector.setFiles(ruta!)

    //3. Confirmación en pantalla (toast) con el recuento de lo aplicado
    await expect(page.getByText(/Configuración importada/)).toBeVisible({ timeout: 15000 })
  })

  test('la API rechaza una configuración inválida', async ({ page, request }) => {
    await login(page)
    const cookies = await page.context().cookies()
    const sesion = cookies.map(c => `${c.name}=${c.value}`).join('; ')

    const res = await request.post('/api/ajustes/configuracion', {
      headers: { cookie: sesion },
      data: { datos: { perfil: { perfilFiscal: 'ninja' } } },
    })
    expect(res.status()).toBe(400)
  })
})
