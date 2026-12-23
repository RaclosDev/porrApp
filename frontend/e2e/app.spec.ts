import { expect, test } from '@playwright/test';
import { isFontRequest } from './fonts';
import type { Group } from '../src/types/api';
import { withLeagueKind } from './leagueKind';
import { ORIGIN } from './origin';

const demoLeague: Group = withLeagueKind('groupStage', {
  id: 1,
  name: 'Porra Global',
  joinCode: null,
  adminParticipantName: null,
  adminUserId: null,
  createdAt: null,
  competitionId: 2,
  competitionName: 'FIFA World Cup 2026',
  competitionExternalId: 'fifa.world',
  groupTournament: true,
  formatType: 'TOURNAMENT',
  poolFormat: 'FULL_BRACKET',
  pichichi: true,
  lockDate: null,
  isLocked: false,
  rules: null,
  imageUrl: null,
});

for (const viewport of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport, serviceWorkers: 'block' });

    test.beforeEach(async ({ page }) => {
      // These UI smoke tests use local fixtures; OAuth and public sports feeds are not exercised.
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (isFontRequest(url)) return route.continue();
        if (url.origin !== ORIGIN) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();

        const responses: Record<string, unknown> = {
          '/api/groups/1': demoLeague,
          '/api/groups/featured': demoLeague,
          '/api/competitions/2/tournament/standings': {},
          '/api/competitions/2/tournament/official-bracket': {},
          '/api/competitions/2/tournament/group-odds': {},
          '/api/matches/radar': { live: [], last: [], next: [] },
          '/api/auth/session/logout': { status: 'success' },
        };
        return route.fulfill({ json: responses[url.pathname] ?? [] });
      });
    });

    test('«Crear mi liga gratis» opens the access over the landing with the create-league destination', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        'La porra con tus amigos',
      );

      await page.getByRole('link', { name: 'Crear mi liga gratis', exact: true }).first().click();
      await expect(page).toHaveURL(/\/login\?redirect=%2Fcrear-liga$/);
      await expect(page.getByRole('heading', { name: 'Entra en PorrApp' })).toBeVisible();
      // En el ordenador se abre encima de la portada. En el móvil el primer toque puede caer en la
      // portada prerenderizada (HTML sin la app aún montada) y abre la página de acceso entera.
      if (viewport.name === 'desktop') {
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Cerrar' }).click();
        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
      expect(errors).toEqual([]);
    });

    test('header login opens /login over the landing and back returns to it', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('link', { name: 'Entrar', exact: true }).click();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole('heading', { name: 'Entra en PorrApp' })).toBeVisible();
      await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute(
        'autocomplete',
        /username/,
      );
      await expect(page.locator('input[type="password"]')).toHaveAttribute(
        'autocomplete',
        'current-password',
      );
      await page.goBack();
      await expect(page).toHaveURL(/\/$/);
    });

    test('a private route redirects to /login with the destination', async ({ page }) => {
      await page.goto('/crear-liga');
      await expect(page).toHaveURL(/\/login\?redirect=%2Fcrear-liga$/);
      await expect(page.getByRole('heading', { name: 'Entra en PorrApp' })).toBeVisible();
    });

    test('opens the public demo and returns to the landing page', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/');
      await page.getByRole('link', { name: 'Probar la demo', exact: true }).first().click();
      const banner = page.locator('#demo-mode-banner');
      await expect(banner).toContainText('datos ficticios');
      await expect(page).toHaveURL('/');
      await expect(banner.getByRole('button', { name: 'LaLiga' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      await banner.getByRole('button', { name: 'UFC' }).click();
      await expect(banner.getByRole('button', { name: 'UFC' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.reload();
      await expect(banner.getByRole('button', { name: 'UFC' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      await banner.getByRole('button', { name: 'Salir', exact: true }).click();
      await expect(page).toHaveURL('/');
      await expect(banner).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        'La porra con tus amigos',
      );
      expect(errors).toEqual([]);
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      test(`the landing page ignores the app theme (system ${colorScheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        const colors = async (theme: string) => {
          await page.goto('/');
          await page.evaluate((value) => localStorage.setItem('porrapp-theme', value), theme);
          await page.reload();
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await expect(page.locator('.landing-page .landing-play__title')).toBeVisible();
          return page
            .locator('.landing-page :is(h1, h2, h3, h4, strong, p, a, button)')
            .evaluateAll((elements) =>
              elements
                .filter((element) => !element.closest('.match-wall'))
                .map((element) => {
                  const style = getComputedStyle(element);
                  return `${element.textContent}: ${style.color} / ${style.backgroundColor}`;
                }),
            );
        };
        const dark = await colors('dark');
        expect(dark.length).toBeGreaterThan(20);
        expect(await colors('light')).toEqual(dark);
        await expect(page.locator('.landing-play__title')).toHaveCSS(
          'color',
          colorScheme === 'light' ? 'rgb(17, 24, 39)' : 'rgb(245, 245, 247)',
        );
      });
    }

    test('the demo opens in the saved theme and leaves it untouched', async ({ page }) => {
      await page.goto('/');
      await page.evaluate(() => localStorage.setItem('porrapp-theme', 'light'));
      await page.goto('/demo');
      await expect(page.locator('#demo-mode-banner')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    });

    test('opens the demo on a league by link without touching the stored session', async ({
      page,
    }) => {
      await page.goto('/demo?liga=laliga');
      const banner = page.locator('#demo-mode-banner');
      await expect(banner.getByRole('button', { name: 'LaLiga' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.goto('/ranking');
      await expect(banner).toBeVisible();
      await expect(page.getByText('Marta').filter({ visible: true }).first()).toBeVisible();

      const stored = await page.evaluate(() => {
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const real = frame.contentWindow!.localStorage;
        return ['has_session', 'my_user_id', 'activeGroupId'].map((key) => real.getItem(key));
      });
      expect(stored).toEqual([null, null, null]);
    });
  });
}
