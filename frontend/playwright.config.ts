import { defineConfig, devices } from '@playwright/test';
import { E2E_PORT, ORIGIN } from './e2e/origin';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  use: {
    // Las horas se ven en la zona del dispositivo; la máquina de la CI está en UTC.
    timezoneId: 'Europe/Madrid',
    baseURL: ORIGIN,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /small-screens/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // Los recorridos críticos, otra vez como en un móvil: pantalla táctil, su ancho y su agente.
      name: 'movil',
      testMatch:
        /(app|auth-routes|dialog-back|home-match-voters|prediction-usability|push-onboarding|ranking-actions|small-screens)\.spec\.ts/,
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${E2E_PORT} --strictPort`,
    url: ORIGIN,
    reuseExistingServer: false,
  },
});
