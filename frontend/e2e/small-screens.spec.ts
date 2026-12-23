import { expect, test, type Page } from '@playwright/test';
import { LEAGUES, mockPredictionApp } from './predictionMocks';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

const names = ['Auditor', 'Miembro18', 'Alejandro Fernández', 'Miembro04', 'Ana'];
const kickoff = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const match = (id: number, home: string, away: string, hours: number) => ({
  id,
  home,
  away,
  date: kickoff(hours),
  finished: hours < 0,
  round: 'Jornada 12',
  status: hours < 0 ? 'FINISHED' : 'TIMED',
  home_score: hours < 0 ? 2 : null,
  away_score: hours < 0 ? 1 : null,
});

/** Liga por jornadas con cuota: unos han pagado y otros (también quien mira) no. */
async function mockFeeLeague(page: Page) {
  await mockPredictionApp(page, LEAGUES.matchday);
  await page.route('**/api/leaderboard?**', (route) =>
    route.fulfill({
      json: names.map((name, index) => ({
        id: index + 1,
        userId: index + 7,
        name,
        total: 33 - index,
        pending: index !== 2 && index !== 4,
        log: [],
      })),
    }),
  );
  await page.route('**/api/leaderboard/matchdays**', (route) =>
    route.fulfill({
      json: [{ label: 'Jornada 12', finished: false, pointsByPrediction: { 3: 6, 5: 3 } }],
    }),
  );
  await page.route('**/api/matches?**', (route) =>
    route.fulfill({
      json: [
        match(1, 'Deportivo', 'Osasuna', -3),
        match(2, 'Real Sociedad', 'Alavés', 20),
        match(3, 'Betis', 'Girona', 22),
      ],
    }),
  );
}

/** Parejas de elementos de `selector` que se pisan dentro de cada `row`. */
const overlaps = (page: Page, row: string, selector: string) =>
  page.evaluate(
    ([rowSelector, itemSelector]) =>
      [...document.querySelectorAll(rowSelector)].flatMap((element) => {
        // El recuadro del texto, no el del elemento: es lo que se ve montado.
        const boxes = [...element.querySelectorAll(itemSelector)].map((item) => {
          const range = document.createRange();
          range.selectNodeContents(item);
          const isButton = item.matches('.lb-open-btn');
          return {
            text: item.textContent?.trim(),
            box: isButton ? item.getBoundingClientRect() : range.getBoundingClientRect(),
          };
        });
        return boxes.flatMap((a, index) =>
          boxes
            .slice(index + 1)
            .filter(
              (b) =>
                Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 &&
                Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1,
            )
            .map((b) => `${a.text} / ${b.text}`),
        );
      }),
    [row, selector] as const,
  );

const RANKING_ITEMS = '.player-link, .lb-unpaid-badge, .lb-open-btn, .lb-total-value';
const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const width of [320, 360, 390, 430]) {
  test(`el ranking con cuota no monta «Ver» sobre el nombre ni sobre «Sin pagar» a ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await mockFeeLeague(page);
    await page.goto('/ranking');
    await expect(page.getByText('Sin pagar').first()).toBeVisible();
    expect(await overlaps(page, '.leaderboard-table tbody tr', RANKING_ITEMS)).toEqual([]);
    expect(await fitsWidth(page)).toBe(true);
  });
}

test('con la letra al 200 % los textos del inicio y del ranking no se montan', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockFeeLeague(page);
  await page.goto('/');
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  await expect(page.getByText('Falta pagar la cuota')).toBeVisible();
  expect(
    await overlaps(page, '.home-status', '.home-status-value, .home-status-ok, .home-status-cta'),
  ).toEqual([]);
  await expect(page.locator('.home-match-card').first()).toBeVisible();
  expect(await overlaps(page, '.home-match-card', '.home-match-name, .home-match-score')).toEqual(
    [],
  );
  expect(await fitsWidth(page)).toBe(true);

  await page.goto('/ranking');
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  await expect(page.getByText('Sin pagar').first()).toBeVisible();
  expect(await overlaps(page, '.leaderboard-table tr', `th, ${RANKING_ITEMS}`)).toEqual([]);
  expect(await overlaps(page, '.sticker', '.sticker-rank, .user-avatar, .poster-title')).toEqual(
    [],
  );
  expect(await fitsWidth(page)).toBe(true);
});

for (const path of ['/', '/ranking', '/jornadas', '/mis-ligas', '/crear-liga']) {
  test(`en horizontal la barra inferior no tapa el final de ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 360 });
    await mockFeeLeague(page);
    await page.goto(path);
    const nav = page.getByRole('navigation', { name: /móvil/ });
    await expect(nav.getByRole('link').first()).toBeVisible();
    await expect(page.locator('main').getByRole('button').first()).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const top = (await nav.boundingBox())!.y;
    const lowest = await page.evaluate(() =>
      Math.max(
        ...[...document.querySelectorAll('main :is(a, button, input, select)')].map(
          (item) => item.getBoundingClientRect().bottom,
        ),
      ),
    );
    expect(lowest).toBeLessThanOrEqual(top);
  });
}

test('el aviso de la llave de acceso espera al contenido y no sale encima de un diálogo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await mockFeeLeague(page);
  await page.addInitScript(() => {
    localStorage.removeItem('passkey_prompt_answered:7');
    // El primer día no se ofrece: se entra como quien ya vino otro día.
    localStorage.setItem('passkey_prompt_since:7', '2026-01-01');
    if (window.PublicKeyCredential)
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () =>
        Promise.resolve(true);
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/matches?**', async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto('/');
  const prompt = page.getByRole('region', { name: 'Entrar con llave de acceso' });
  await expect(page.getByRole('navigation', { name: /móvil/ })).toBeVisible();
  // Margen de sobra para que saliera si no esperase a los partidos.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1500)));
  await expect(prompt).toHaveCount(0);

  release();
  await expect(prompt).toBeVisible();
  await page.getByRole('button', { name: /participante/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(prompt).toHaveCount(0);
  await page.goBack();
  await expect(prompt).toBeVisible();
});

test('el enlace de vuelta de crear torneo se puede tocar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await mockPredictionApp(page, LEAGUES.matchday);
  await page.goto('/torneos/nuevo');
  const box = (await page.getByRole('link', { name: '← Mis ligas' }).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
});
