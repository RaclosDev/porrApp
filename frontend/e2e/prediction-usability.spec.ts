import { expect, test, type Page } from '@playwright/test';
import { realFonts } from './fonts';
import { WORLD_CUP_2026_FORMAT } from '../src/utils/firstKnockoutRound';
import { withLeagueKind } from './leagueKind';
import { LEAGUES, mockPredictionApp, worldLeague } from './predictionMocks';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

const MOBILE = { width: 375, height: 812 };

/** Lleva la página y cualquier panel con scroll propio hasta el final. */
const scrollToEnd = (page: Page) =>
  page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

for (const width of [1280, 1440]) {
  test(`el cuadro de escritorio enseña el nombre entero y la bandera junto a los puntos a ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await mockPredictionApp(page, LEAGUES.world);
    await page.goto('/prediction');

    const tree = page.locator('.bracket-paper-board .bracket-tree-match');
    await expect(tree.getByText('Alemania', { exact: true }).first()).toBeVisible();
    await expect(tree.locator('.team-slot-points').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const slots = await tree.locator('.team-slot').evaluateAll((elements) =>
      elements.map((slot) => {
        const name = slot.querySelector<HTMLElement>('.team-slot-name')!;
        const flag = slot.querySelector('img');
        return {
          name: name.textContent,
          // Ni puntos suspensivos ni una tercera línea cortada.
          cut: name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1,
          flagWidth: flag ? flag.getBoundingClientRect().width : null,
        };
      }),
    );
    // 16avos, octavos y cuartos de los dos lados.
    expect(slots).toHaveLength(56);
    expect(slots.filter((slot) => slot.cut).map((slot) => slot.name)).toEqual([]);
    expect(slots.filter((slot) => slot.flagWidth !== 18).map((slot) => slot.name)).toEqual([]);
    await realFonts(page);
    await page
      .locator('.bracket-paper-board')
      .screenshot({ path: testInfo.outputPath(`cuadro-${width}.png`) });
  });
}

for (const width of [360, 375, 390]) {
  test(`el cuadro del móvil no parte ninguna palabra a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await mockPredictionApp(page, LEAGUES.world);
    // Resultados con dos rondas jugadas: gana siempre el primero de cada cruce.
    const { groups, firstKnockoutRound } = WORLD_CUP_2026_FORMAT;
    const first = firstKnockoutRound.map((pair) => pair.map((slot) => `E${slot}`));
    const second = first.flatMap(([home], index) =>
      index % 2 ? [] : [[home, first[index + 1][0]]],
    );
    const played = (round: string, pairs: string[][]) =>
      pairs.map(([home, away], index) => ({
        id: index + (round === 'r32' ? 1 : 101),
        home,
        away,
        date: `2026-07-0${round === 'r32' ? 1 : 5}T18:00:00Z`,
        round,
        finished: true,
        status: 'FINISHED',
        winner: home,
        home_score: 2,
        away_score: 1,
      }));
    const standings = groups.map((group) => [
      group,
      { [`E1${group}`]: { pos: 1, mp: 1 }, [`E2${group}`]: { pos: 2, mp: 1 } },
    ]);
    await page.route('**/tournament/standings', (route) =>
      route.fulfill({ json: Object.fromEntries(standings) }),
    );
    await page.route('**/api/matches?**', (route) =>
      route.fulfill({ json: [...played('r32', first), ...played('r16', second)] }),
    );

    for (const [path, extra] of [
      ['/bracket', '.team-slot-score'],
      ['/prediction', '.team-slot-points'],
    ]) {
      await page.goto(path);
      await page.getByRole('tab', { name: '16avos' }).click();
      await expect(page.locator(`.mb-match-next ${extra}`).first()).toBeVisible();
      await realFonts(page);
      const broken = await page.locator('.mb-round .team-slot-name').evaluateAll(
        (names, longest) =>
          names.flatMap((name) => {
            const text = name.firstChild as Text;
            const real = text.data;
            // En cada casilla, su equipo y las palabras más largas del torneo.
            const bad = [real, ...longest].filter((label) => {
              text.data = label;
              const range = document.createRange();
              const split = [...label.matchAll(/\S+/g)].some(({ 0: word, index }) => {
                range.setStart(text, index);
                range.setEnd(text, index + word.length);
                return range.getClientRects().length > 1;
              });
              return split || name.scrollWidth > name.clientWidth;
            });
            text.data = real;
            return bad;
          }),
        ['Marruecos', 'Uzbekistán', 'Inglaterra'],
      );
      expect([...new Set(broken)], path).toEqual([]);
    }
  });
}

test('en móvil las jornadas se guardan al pulsar, sin ningún botón de guardar', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE);
  const writes = await mockPredictionApp(page, LEAGUES.matchday);
  await page.goto('/jornadas');

  await expect(page.getByText('Real Madrid').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /guardar/i })).toHaveCount(0);

  await page.getByRole('button', { name: /^Predecir 1 en Real Madrid/ }).click();

  await expect.poll(() => writes).toContain('POST /api/predictions/matchday');
  await expect(page.getByRole('button', { name: /guardar/i })).toHaveCount(0);
});

test.describe('cuadro propio en móvil', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(MOBILE);
  });

  test('el equipo sin rival «pasa directo» y la final queda por encima de la barra inferior', async ({
    page,
  }) => {
    await mockPredictionApp(page, LEAGUES.custom);
    await page.goto('/prediction');

    const bracket = page.locator('.mobile-bracket');
    await bracket.getByRole('tab', { name: 'Cuartos' }).click();
    await expect(bracket.getByText('Blancos', { exact: true }).first()).toBeVisible();
    await expect(bracket.getByText('Pasa directo').first()).toBeVisible();
    await expect(page.getByText('Descanso')).toHaveCount(0);

    await bracket.getByRole('tab', { name: /final/i }).click();
    const final = bracket.locator('.finale-final');
    await expect(final.getByRole('heading', { name: 'La gran final' })).toBeVisible();
    await scrollToEnd(page);
    const finalBox = (await final.boundingBox())!;
    const navBox = (await page.getByRole('navigation', { name: /móvil/ }).boundingBox())!;
    expect(finalBox.y + finalBox.height).toBeLessThanOrEqual(navBox.y);
  });

  test('un campeón de nombre largo se lee entero, en dos líneas', async ({ page }) => {
    await mockPredictionApp(page, LEAGUES.world);
    await page.goto('/prediction');
    await page.getByRole('tab', { name: 'Semis y final' }).click();
    const name = page.locator('.finale-champion .team-slot-name').filter({ visible: true });
    await expect(name).toBeVisible();
    await realFonts(page);
    const box = await name.evaluate((element) => {
      element.textContent = 'Atlético Peña Los Amigos de Siempre';
      const range = document.createRange();
      range.selectNodeContents(element);
      const lines = [...range.getClientRects()];
      const card = element.closest('.finale-final')!.getBoundingClientRect();
      return {
        lines: lines.length,
        inside: lines.every((line) => line.left >= card.left && line.right <= card.right),
      };
    });
    expect(box).toEqual({ lines: 2, inside: true });
  });

  test('avisa al salir con el cuadro a medias: al cambiar de pantalla y al cerrar la pestaña', async ({
    page,
  }) => {
    await mockPredictionApp(page, LEAGUES.custom);
    await page.goto('/prediction');
    const nav = page.getByRole('navigation', { name: /móvil/ });

    await page.getByRole('button', { name: 'Pasar a Rojos' }).first().click();
    await nav.getByRole('link', { name: 'Ranking' }).click();

    const dialog = page.getByRole('alertdialog', { name: '¿Salir sin guardar?' });
    await expect(dialog).toContainText('no cuenta hasta completar el cuadro');
    await dialog.getByRole('button', { name: 'Seguir aquí' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/prediction$/);
    await expect(page.getByRole('button', { name: 'Pasar a Rojos' }).first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Cerrar o recargar la pestaña: el navegador pide confirmación.
    const browserDialog = page.waitForEvent('dialog');
    await page.close({ runBeforeUnload: true });
    const leaving = await browserDialog;
    expect(leaving.type()).toBe('beforeunload');
    await leaving.dismiss();

    await nav.getByRole('link', { name: 'Ranking' }).click();
    await dialog.getByRole('button', { name: 'Salir' }).click();
    await expect(page).toHaveURL(/\/ranking$/);
  });

  test('sin tocar nada se sale sin preguntar', async ({ page }) => {
    await mockPredictionApp(page, LEAGUES.custom);
    await page.goto('/prediction');
    await expect(page.locator('.mobile-bracket')).toBeVisible();

    await page
      .getByRole('navigation', { name: /móvil/ })
      .getByRole('link', { name: 'Ranking' })
      .click();

    await expect(page).toHaveURL(/\/ranking$/);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });
});

for (const theme of ['light', 'dark'] as const) {
  test(`el resultado elegido de una serie de la NBA se lee en ${theme === 'light' ? 'claro' : 'oscuro'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockPredictionApp(page, LEAGUES.custom);
    await page.addInitScript((value) => localStorage.setItem('porrapp-theme', value), theme);
    const nba = withLeagueKind('knockoutDraw', {
      id: 2,
      name: 'Playoffs',
      adminUserId: 7,
      competitionId: 19,
      competitionName: 'NBA · Playoffs',
      competitionExternalId: 'nba',
      knockoutDraw: true,
      formatType: 'TOURNAMENT',
      poolFormat: 'KNOCKOUTS_ONLY',
      pichichi: false,
      isLocked: false,
    });
    await page.route('**/api/groups/2', (route) => route.fulfill({ json: nba }));
    await page.route('**/api/groups/mine', (route) => route.fulfill({ json: [nba] }));
    await page.route('**/api/groups/2/competition/lock-state', (route) =>
      route.fulfill({
        json: {
          mode: 'PER_MATCH',
          offsetMinutes: 0,
          lockDate: null,
          lockedGroups: [],
          lockedPicks: [[false]],
          anyLocked: false,
          fullyLocked: false,
          nextLockAt: null,
          knockoutRounds: [
            {
              round: 'final',
              drawn: true,
              expectedTies: 1,
              bestOf: 7,
              ties: [
                { home: 'Knicks', away: 'Lakers', winner: null, matchIds: [], conference: null },
              ],
            },
          ],
        },
      }),
    );
    await page.goto('/prediction');
    await page.getByRole('button', { name: /Knicks/ }).click();
    const chosen = page.getByRole('button', { name: /4-1/ });
    await chosen.click();
    await expect(chosen).toHaveAttribute('aria-pressed', 'true');
    // El fondo de la elegida lo pinta el resalte que se desliza, no el botón.
    const contrast = () =>
      chosen.evaluate((button) => {
        const light = (color: string) => {
          const [r, g, b] = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map((value) => {
            const channel = Number(value) / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const sliding = button.parentElement!.classList.contains('has-slider');
        const back = sliding
          ? getComputedStyle(button.parentElement!, '::before')
          : getComputedStyle(button);
        const [low, high] = [getComputedStyle(button).color, back.backgroundColor]
          .map(light)
          .sort((a, b) => a - b);
        return (high + 0.05) / (low + 0.05);
      });
    await expect.poll(contrast).toBeGreaterThan(4.5);
  });
}

for (const [theme, ink] of [
  ['light', 'rgb(17, 18, 20)'],
  ['dark', 'rgb(250, 250, 250)'],
]) {
  test(`el tercero elegido se distingue de los demás (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockPredictionApp(page, LEAGUES.world);
    const open = { ...worldLeague, isLocked: false };
    const teams = (names: string[]) => names.map((name) => ({ name }));
    for (const [path, json] of [
      ['**/api/groups/1', open],
      ['**/api/groups/mine', [open]],
      ['**/api/predictions/mine*', []],
      [
        '**/tournament/group-odds',
        { A: teams(['España', 'Italia', 'Chile']), B: teams(['Francia', 'Japón', 'Perú']) },
      ],
    ] as const)
      await page.route(path, (route) => route.fulfill({ json }));
    await page.addInitScript((value) => localStorage.setItem('porrapp-theme', value), theme);
    await page.goto('/prediction');
    for (const [group, team] of [
      ['A', 'Chile'],
      ['B', 'Perú'],
    ]) {
      await page.getByRole('combobox', { name: `Grupo ${group}, 3.º clasificado` }).click();
      await page.getByRole('option', { name: team }).click();
    }

    const chosen = page.getByRole('button', { name: 'Chile', exact: true });
    const other = page.getByRole('button', { name: 'Perú', exact: true });
    await chosen.click();
    await expect(chosen).toHaveAttribute('aria-pressed', 'true');
    // Como el resto de lo elegido en la app: relleno de tinta. Las reglas generales no lo pisan.
    await expect(chosen).toHaveCSS('background-color', ink);
    await expect(other).not.toHaveCSS('background-color', ink);
  });
}

for (const width of [360, 390]) {
  test(`la final más repetida enseña sus dos equipos enteros (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockPredictionApp(page, LEAGUES.world);
    const final = ['Bosnia y Herzegovina', 'República Democrática del Congo'];
    await page.route('**/api/predictions?groupId=1*', (route) =>
      route.fulfill({
        json: [
          {
            key: '21',
            hash: null,
            paid: true,
            participantName: 'Auditor',
            userId: 7,
            predictionName: 'Mi porra',
            groupId: 1,
            data: { final, champion: final[0] },
          },
        ],
      }),
    );
    await page.goto('/stats');
    const row = page.getByRole('region', { name: 'Finales más repetidas' }).getByRole('listitem');
    const label = row.locator('.truncate').first();
    await expect(label).toContainText(final[1]);
    expect(await label.evaluate((box) => box.scrollWidth - box.clientWidth)).toBeLessThanOrEqual(0);
    // Los dos escudos, dentro de la fila.
    const inside = await label.evaluate((box) => {
      const limit = box.getBoundingClientRect().right;
      return [...box.querySelectorAll('img, svg')].map(
        (icon) => icon.getBoundingClientRect().right <= limit,
      );
    });
    expect(inside).toEqual([true, true]);
  });
}
