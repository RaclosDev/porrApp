import { expect, test } from '@playwright/test';
import { isFontRequest } from './fonts';
import { withLeagueKind } from './leagueKind';
import { DEFAULT_SCORING, leagueScoring } from '../src/test/fixtures';
import { ORIGIN } from './origin';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

for (const width of [390, 1440]) {
  test(`las reglas de una liga a 1X2 se leen at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('isDemoMode', 'true');
      localStorage.setItem('activeGroupId', '1');
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (isFontRequest(url)) return route.continue();
      if (url.origin !== ORIGIN) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const responses: Record<string, unknown> = {
        '/api/groups/1': withLeagueKind('matchday', {
          id: 1,
          name: 'Liga de prueba',
          competitionId: 2,
          competitionName: 'LaLiga',
          formatType: 'LEAGUE',
          poolFormat: 'MATCH_DAY',
          pichichi: false,
          isLocked: false,
        }),
        '/api/groups/1/scoring': leagueScoring({
          poolFormat: 'MATCH_DAY',
          rules: { ...DEFAULT_SCORING, scorePrediction: 0 },
        }),
        '/api/matches/radar': { live: [], last: [], next: [] },
      };
      return route.fulfill({ json: responses[url.pathname] ?? [] });
    });
    await page.goto('/grupos');
    await page.getByRole('button', { name: 'Reglas', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Predecir el marcador', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Resultado exacto', { exact: true })).toHaveCount(0);
    await expect(dialog.getByText('Signo 1X2', { exact: true })).toBeVisible();
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
  });
}
