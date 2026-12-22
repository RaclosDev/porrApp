import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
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
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
  },
});
