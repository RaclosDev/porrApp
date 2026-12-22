import { expect, test, type Page } from '@playwright/test';
import { isFontRequest } from './fonts';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

const ORIGIN = 'http://127.0.0.1:4173';

const competitions = [
  { id: 4, name: 'LaLiga EA Sports', externalId: 'esp.1', formatType: 'LEAGUE', sport: 'FOOTBALL' },
  {
    id: 5,
    name: 'UEFA Champions League',
    externalId: 'uefa.champions',
    formatType: 'LEAGUE',
    sport: 'FOOTBALL',
  },
  { id: 8, name: 'Bundesliga', externalId: 'ger.1', formatType: 'LEAGUE', sport: 'FOOTBALL' },
  {
    id: 10,
    name: 'Copa del Rey',
    externalId: 'esp.copa_del_rey',
    formatType: 'TOURNAMENT',
    sport: 'FOOTBALL',
  },
  { id: 46, name: 'Fórmula 1', externalId: 'f1', formatType: 'RACE', sport: 'FORMULA_1' },
  { id: 47, name: 'UFC', externalId: 'mma.ufc', formatType: 'EVENTS', sport: 'MMA' },
  { id: 20, name: 'NFL', externalId: 'nfl', formatType: 'LEAGUE', sport: 'AMERICAN_FOOTBALL' },
  {
    id: 53,
    name: 'NBA · Temporada regular',
    externalId: 'nba.regular',
    formatType: 'LEAGUE',
    sport: 'BASKETBALL',
  },
  {
    id: 24,
    name: 'Roland Garros · masculino',
    externalId: 'tennis.atp.172',
    formatType: 'TOURNAMENT',
    sport: 'TENNIS',
    tennis: {
      tournamentId: 172,
      tournament: 'Roland Garros',
      level: 'GRAND_SLAM',
      draw: 'MEN',
      setsToWin: 3,
      startDate: null,
      endDate: null,
    },
  },
];

/** Sesión y catálogo simulados; los logos de ESPN no se descargan, así se prueba su icono de reserva. */
async function openWizard(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('has_session', '1');
    localStorage.setItem('my_prediction_name', 'Auditor');
    localStorage.setItem('userId', '7');
    localStorage.setItem('passkey_prompt_answered:7', '1');
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (isFontRequest(url)) return route.continue();
    if (url.origin !== ORIGIN) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const responses: Record<string, unknown> = {
      '/api/auth/session/refresh': { token: 'local-fixture' },
      '/api/users/me': {
        userId: 7,
        participantName: 'Auditor',
        profileSetupCompleted: true,
        lastSelectedGroupId: null,
        avatarUrl: null,
      },
      '/api/competitions': competitions,
      '/api/matches/radar': { live: [], last: [], next: [] },
    };
    return route.fulfill({ json: responses[url.pathname] ?? [] });
  });
  await page.goto('/crear-liga');
  await page.getByRole('button', { name: /Porra/ }).click();
}

const mark = (page: Page, name: string | RegExp) =>
  page
    .locator('label.create-league-option')
    .filter({ has: page.getByRole('radio', { name, exact: true }) })
    .locator('.create-league-option-mark');

test('al crear una liga, cada deporte y cada competición llevan su icono en el móvil', async ({
  page,
}) => {
  await openWizard(page);

  for (const sport of ['Fútbol', 'Tenis', 'Fórmula 1', 'Baloncesto', 'Fútbol americano', 'UFC']) {
    const tile = page
      .locator('label.create-league-sport')
      .filter({ has: page.getByRole('radio', { name: sport, exact: true }) });
    await expect(tile.locator('.create-league-art')).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('radio', { name: 'Fútbol', exact: true }).check();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  // Sin acceso a ESPN, el logo cae al icono del deporte y la ficha no se queda en blanco.
  await expect(mark(page, 'LaLiga EA Sports').locator('svg, img').first()).toBeVisible();
  await expect(mark(page, 'Competición personalizada').locator('.create-league-art')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
