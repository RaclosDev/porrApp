import { expect, test } from '@playwright/test';
import { withLeagueKind } from './leagueKind';
import { LEAGUES, mockPredictionApp } from './predictionMocks';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

const TEAMS = [
  ['Rayo', 'Betis'],
  ['Getafe', 'Celta'],
  ['Elche', 'Girona'],
];
const SAVED = ['Rayo', 'Getafe', 'Elche'];

/**
 * Lo tocado mientras otro envío iba en camino salía solo, con el cuadro aún sin cargar, y borraba los demás cruces.
 * El servidor de aquí guarda lo que le llega, sin ayudar.
 */
for (const way of ['vuelve la red', 'se sale y se vuelve enseguida'] as const) {
  test(`Copa: si ${way}, tocar otro cruce no borra los demás`, async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockPredictionApp(page, LEAGUES.custom);
    const cup = withLeagueKind('knockoutDraw', {
      id: 2,
      name: 'Copa',
      adminUserId: 7,
      competitionId: 18,
      competitionName: 'Copa del Rey',
      competitionExternalId: 'esp.copa_del_rey',
      knockoutDraw: true,
      formatType: 'TOURNAMENT',
      poolFormat: 'KNOCKOUTS_ONLY',
      pichichi: false,
      isLocked: false,
    });
    let stored: (string | null)[][] = [SAVED];
    let release: (() => void) | null = null;
    await page.route('**/api/groups/2', (route) => route.fulfill({ json: cup }));
    await page.route('**/api/groups/mine', (route) => route.fulfill({ json: [cup] }));
    await page.route('**/api/groups/2/competition/lock-state', (route) =>
      route.fulfill({
        json: {
          mode: 'PER_MATCH',
          offsetMinutes: 0,
          lockDate: null,
          lockedGroups: [],
          lockedPicks: [[false, false, false]],
          anyLocked: false,
          fullyLocked: false,
          nextLockAt: null,
          knockoutRounds: [
            {
              round: 'r16',
              drawn: true,
              expectedTies: 3,
              ties: TEAMS.map(([home, away]) => ({ home, away, winner: null, matchIds: [] })),
            },
          ],
        },
      }),
    );
    await page.route('**/api/predictions/mine', (route) =>
      route.fulfill({
        json: [
          {
            key: '21',
            hash: null,
            paid: true,
            participantName: 'Auditor',
            userId: 7,
            predictionName: 'Mi porra',
            groupId: 2,
            data: { groups: {}, customRounds: stored, r16: [], champion: null },
          },
        ],
      }),
    );
    await page.route(/\/api\/predictions\?groupId=2$/, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const { customRounds } = route.request().postDataJSON() as { customRounds: string[][] };
      stored = customRounds;
      // La respuesta al primer envío no llega hasta que se diga.
      if (!release) await new Promise<void>((resolve) => (release = resolve));
      return route.fulfill({ json: { id: 21, status: 'creada_con_exito' } });
    });

    await page.goto('/prediction');
    const team = (name: string) => page.getByRole('button', { name: new RegExp(name) });
    await expect(team('Elche')).toHaveAttribute('aria-pressed', 'true');
    if (way === 'vuelve la red') {
      await context.setOffline(true);
      await team('Betis').click();
      await expect(page.getByText('Sin enviar')).toBeVisible();
      await context.setOffline(false);
      await expect.poll(() => release !== null).toBe(true);
      // Lo que se estaba viendo no se va.
      await expect(team('Elche')).toHaveAttribute('aria-pressed', 'true');
    } else {
      const menu = page.getByRole('navigation', { name: /móvil/ });
      await team('Betis').click();
      await expect.poll(() => release !== null).toBe(true);
      await menu.getByRole('link', { name: 'Ranking' }).click();
      await expect(page).toHaveURL(/ranking/);
      await menu.getByRole('link', { name: /porra/i }).click();
      await expect(page.getByRole('heading', { name: 'Eliminatorias' })).toBeVisible();
    }
    // Un toque entre tanto, si hay dónde, espera y se envía después con lo demás: nunca solo.
    await team('Celta')
      .click({ timeout: 1500 })
      .catch(() => undefined);
    await page.waitForTimeout(900);
    release!();
    await expect(team('Betis')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Guardado')).toBeVisible();
    await team('Girona').click();
    await expect
      .poll(() => stored)
      .toEqual([['Betis', way === 'vuelve la red' ? 'Celta' : 'Getafe', 'Girona']]);
  });
}
