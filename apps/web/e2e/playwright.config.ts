import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  // Un solo worker: los3 proyectos comparten IP y cada carga de página
  // consulta Supabase (`auth/user`); en paralelo se perdía la sesión a
  // mitad de suite y los specs de fiscal veían el wizard otra vez.
  workers: 1,
  forbidOnly: !!process.env.CI,
  // Transitorios (rate limit de auth, latencia): un reintento basta;
  // un fallo real sigue fallando (dos intentos seguidos)
  retries: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    port: 3000,
    reuseExistingServer: !process.env.CI,
    cwd: '../../..',
  },
})
