// Testes E2E (npm run test:e2e). Sobe o servidor local e roda os fluxos da interface com o Supabase simulado.
// Por padrão usa o Chromium do Playwright (npx playwright install chromium); PW_CHANNEL=msedge ou chrome
// usa o navegador já instalado.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 3100);

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.spec.mjs',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.PW_CHANNEL || undefined,
    trace: 'off',
    // O service worker buscaria arquivos por fora das rotas simuladas; só os testes do PWA o liberam.
    serviceWorkers: 'block',
    viewport: { width: 1280, height: 900 },
  },
  projects: [
    { name: 'desktop', testIgnore: /celular/ },
    { name: 'celular', testMatch: /celular/, use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL || undefined } },
  ],
  webServer: {
    command: 'node server.mjs',
    url: `http://127.0.0.1:${PORT}/`,
    env: { PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
  },
});
