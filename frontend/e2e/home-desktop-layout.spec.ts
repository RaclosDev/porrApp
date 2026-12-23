import { expect, test } from '@playwright/test';
import { isFontRequest, realFonts } from './fonts';
import { withLeagueKind } from './leagueKind';
import { ORIGIN } from './origin';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

test('home previews split the column evenly and fill at least the screen', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => {
    localStorage.setItem('has_session', '1');
    localStorage.setItem('passkey_prompt_answered:7', '1');
  });
  const league = withLeagueKind('matchday', {
    id: 1,
    name: 'Liga de amigos',
    adminUserId: 7,
    competitionId: 2,
    competitionName: 'LaLiga',
    formatType: 'LEAGUE',
    poolFormat: 'MATCH_DAY',
    pichichi: false,
    isLocked: false,
  });
  const players = Array.from({ length: 6 }, (_, index) => ({
    id: index + 7,
    userId: index + 7,
    name: `Amigo ${index + 1}`,
    total: 33 - index,
  }));
  let matchCount = 10;
  let finishedCount = 0;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (isFontRequest(url)) return route.continue();
    if (url.origin !== ORIGIN) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const responses: Record<string, unknown> = {
      '/api/auth/session/refresh': { token: 'local-fixture' },
      '/api/users/me': {
        userId: 7,
        participantName: 'Amigo 1',
        profileSetupCompleted: true,
        lastSelectedGroupId: 1,
      },
      '/api/groups/1': league,
      '/api/groups/mine': [league],
      '/api/leaderboard': players,
      '/api/matches': [
        ...Array.from({ length: finishedCount }, (_, index) => ({
          id: 100 + index,
          home: `Casa ${index + 1}`,
          away: `Fuera ${index + 1}`,
          date: new Date(Date.now() - (index + 2) * 86_400_000).toISOString(),
          finished: true,
          round: 'Jornada 13',
          status: 'FINISHED',
          home_score: 1,
          away_score: 0,
        })),
        ...Array.from({ length: matchCount }, (_, index) => ({
          id: index + 1,
          home: `Local ${index + 1}`,
          away: `Visitante ${index + 1}`,
          date: new Date(Date.now() + (index + 1) * 3_600_000).toISOString(),
          finished: false,
          round: 'Jornada 13',
          status: 'TIMED',
          home_score: null,
          away_score: null,
        })),
      ],
      '/api/competitions/2/standings': Array.from({ length: 20 }, (_, index) => ({
        rank: index + 1,
        teamName: `Equipo ${index + 1}`,
        gamesPlayed: 12,
        points: 33 - index,
      })),
      '/api/matches/radar': { live: [], last: [], next: [] },
    };
    return route.fulfill({ json: responses[url.pathname] ?? [] });
  });
  await page.goto('/');
  await expect(page.locator('#app-splash')).toBeHidden();
  await expect(page.locator('.home-match-card')).toHaveCount(10);
  await expect(page.locator('.home-summary-panel')).toHaveCount(2);
  const bounds = () =>
    page.locator('.home-dashboard-grid').evaluate((grid) => {
      const matches = grid.children[0].getBoundingClientRect();
      const sidebar = grid.children[1].getBoundingClientRect();
      const panels = [...grid.querySelectorAll('.home-summary-panel')].map((panel) =>
        panel.getBoundingClientRect(),
      );
      return {
        matches: { top: matches.top, bottom: matches.bottom },
        sidebar: { top: sidebar.top, bottom: sidebar.bottom },
        panels: panels.map(({ top, bottom, height }) => ({ top, bottom, height })),
        overflow: document.documentElement.scrollWidth > innerWidth,
        viewport: innerHeight,
      };
    });
  const rankingRows = page.getByRole('list', { name: 'Top del ranking' }).getByRole('listitem');
  const tableRows = page.getByRole('list', { name: 'Tabla' }).getByRole('listitem');
  await expect(rankingRows).toHaveCount(6);
  // En escritorio la tabla enseña un número fijo de filas, no las que quepan en la pantalla.
  await expect(tableRows).toHaveCount(8);

  const rowHeight = async () => (await rankingRows.first().boundingBox())?.height ?? 0;
  const desktopRowHeight = await rowHeight();
  const desktop = await bounds();
  expect(Math.abs(desktop.matches.top - desktop.panels[0].top)).toBeLessThan(2);
  expect(Math.abs(desktop.panels[0].height - desktop.panels[1].height)).toBeLessThan(2);
  expect(desktop.panels[1].top).toBeCloseTo(desktop.panels[0].bottom + 18, 0);
  expect(desktop.panels[1].bottom).toBeLessThan(desktop.matches.bottom);
  expect(desktop.overflow).toBe(false);
  await realFonts(page);
  await page.screenshot({ path: testInfo.outputPath('desktop.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(rankingRows).toHaveCount(5);
  await expect(tableRows).toHaveCount(5);
  // En el móvil cada fila se toca con el dedo: 44 px.
  expect(await rowHeight()).toBeGreaterThanOrEqual(44);
  const mobile = await bounds();
  expect(mobile.sidebar.top).toBeGreaterThan(mobile.matches.bottom);
  expect(mobile.panels[0].height).toBeLessThan(desktop.panels[0].height);
  expect(mobile.overflow).toBe(false);
  await realFonts(page);
  await page.screenshot({ path: testInfo.outputPath('mobile.png'), fullPage: true });

  matchCount = 3;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await expect(page.locator('#app-splash')).toBeHidden();
  const pendingCards = await page.locator('.home-match-card').count();
  expect(pendingCards).toBeLessThan(6);
  // Con pocos partidos los paneles siguen igual: las mismas filas y el mismo alto.
  await expect(rankingRows).toHaveCount(6);
  await expect(tableRows).toHaveCount(8);
  const few = await bounds();
  expect(Math.abs(few.panels[0].height - few.panels[1].height)).toBeLessThan(2);
  expect(few.panels[0].height).toBeCloseTo(desktop.panels[0].height, 0);
  expect(await rowHeight()).toBeCloseTo(desktopRowHeight);

  // A mitad de jornada la lista va en dos bloques con su rótulo: lo que queda por jugar y los
  // resultados, el último primero. La píldora sube arriba el otro bloque.
  finishedCount = 12;
  await page.reload();
  await expect(page.locator('#app-splash')).toBeHidden();
  const cards = page.locator('.home-match-card');
  const blocks = page.locator('.home-match-divider');
  await expect(cards).toHaveCount(10);
  await expect(blocks).toHaveText(['Por jugar', 'Resultados']);
  await expect(cards.first()).toContainText('Local 1');
  await expect(cards.nth(3)).toContainText('Casa 1');
  await expect(cards.last()).toContainText('Casa 7');
  await page.getByRole('button', { name: 'Resultados' }).click();
  await expect(cards).toHaveCount(10);
  await expect(blocks).toHaveText(['Resultados', 'Por jugar']);
  await expect(cards.first()).toContainText('Casa 1');
  await expect(cards.last()).toContainText('Local 3');
  // Los menús solo llevan nombre de transición mientras dura el cambio.
  await expect(page.locator('html')).not.toHaveClass(/is-reordering/);
  await expect(page.locator('.top-bar')).toHaveCSS('view-transition-name', 'none');
  await page.getByRole('button', { name: 'Por jugar' }).click();
  await expect(cards.first()).toContainText('Local 1');
});
