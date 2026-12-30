import { expect, test, type Page } from '@playwright/test';
import { ORIGIN } from './origin';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

/** La liga de juegos tal como la manda `/api/groups/mine`. */
const group = {
  id: 9,
  name: 'Los viernes',
  kind: 'SCOREBOARD',
  joinCode: 'VIERNES',
  adminUserId: 7,
  adminParticipantName: 'Ana',
  competitionId: null,
  competitionName: null,
  formatType: null,
  poolFormat: 'MATCH_DAY',
  pichichi: false,
  isLocked: false,
};

const chinchon = {
  key: 'chinchon',
  name: 'Chinchón',
  category: 'Baraja española',
  aliases: ['chinchon'],
  sheet: 'ROUND_POINTS',
  rules: { direction: 'LOW', target: 100, atTarget: 'OUT' },
  minPlayers: 2,
  maxPlayers: 8,
  hint: 'Se queda fuera quien pasa de 100.',
};

interface FakeEntry {
  id: number;
  number: number;
  set: null;
  note: null;
  values: { sideId: number; points: number | null; won: boolean }[];
  createdAt: string;
}

/**
 * Un servidor de mentira en memoria con lo justo de la API de juegos para recorrer una noche: elegir
 * juego del catálogo, empezar, apuntar dos rondas, terminar y ver el ranking.
 */
function fakeBoard() {
  const players = [
    { id: 11, name: 'Ana', linked: true, me: true, matches: 0 },
    { id: 12, name: 'Bea', linked: false, me: false, matches: 0 },
    { id: 13, name: 'Carlos', linked: false, me: false, matches: 0 },
  ];
  const games: Record<string, unknown>[] = [];
  let match: Record<string, unknown> | null = null;
  const entries: FakeEntry[] = [];
  let status = 'PLAYING';
  let sides: { id: number; seat: number; playerIds: number[] }[] = [];

  const totals = () =>
    sides.map((side) => ({
      side,
      total: entries.reduce(
        (sum, entry) => sum + (entry.values.find((value) => value.sideId === side.id)?.points ?? 0),
        0,
      ),
    }));
  const placements = () => {
    const sorted = [...totals()].sort((a, b) => a.total - b.total);
    return new Map(sorted.map((item, index) => [item.side.id, index + 1]));
  };
  const view = () => {
    const place = placements();
    const finished = status === 'FINISHED';
    const points = [3, 1, 0];
    return {
      ...match,
      status,
      version: entries.length,
      entries,
      canEdit: !finished,
      canReopen: finished,
      canDelete: true,
      watchToken: 'mirar123',
      finishedAt: finished ? new Date().toISOString() : null,
      sides: sides.map((side) => ({
        id: side.id,
        seat: side.seat,
        name: null,
        playerIds: side.playerIds,
        playerNames: side.playerIds.map((id) => players.find((p) => p.id === id)?.name ?? '?'),
        fields: {},
        placement: finished ? place.get(side.id) : null,
        leaguePoints: finished ? points[(place.get(side.id) ?? 3) - 1] : null,
      })),
      state: {
        sides: totals().map(({ side, total }) => ({
          sideId: side.id,
          total,
          current: total,
          wins: 0,
          eliminated: total > 100,
          toTarget: 100 - total,
          placement: place.get(side.id),
          extras: {},
        })),
        finished: false,
        reason: null,
        currentSet: null,
        leaderSideIds: entries.length ? [[...place.entries()].find(([, p]) => p === 1)![0]] : [],
        draw: false,
      },
    };
  };
  const summary = () => {
    const current = view();
    return {
      id: 501,
      gameId: 301,
      gameName: 'Chinchón',
      sheet: 'ROUND_POINTS',
      status,
      number: 1,
      playedOn: '2026-12-04',
      sides: current.sides.map((side) => ({
        id: side.id,
        name: null,
        playerIds: side.playerIds,
        total: current.state.sides.find((s) => s.sideId === side.id)?.total ?? 0,
        placement: side.placement,
        leaguePoints: side.leaguePoints,
      })),
      entries: entries.length,
      tournamentRound: null,
      startedAt: '2026-12-04T20:00:00Z',
      finishedAt: null,
    };
  };
  const league = () => ({
    id: 9,
    name: 'Los viernes',
    joinCode: 'VIERNES',
    admin: true,
    myPlayerId: 11,
    players,
    games,
    playing: match && status === 'PLAYING' ? [summary()] : [],
    tonight: match
      ? {
          id: 1,
          playedOn: '2026-12-04',
          title: null,
          scheduled: false,
          format: null,
          formatGameId: null,
          attendance: [],
          matches: [summary()],
        }
      : null,
    upcoming: [],
    leader: null,
    season: '2026',
  });
  const standings = () => ({
    season: '2026',
    seasons: ['2026'],
    gameId: null,
    rows:
      status === 'FINISHED'
        ? view()
            .sides.sort((a, b) => (a.placement ?? 9) - (b.placement ?? 9))
            .map((side) => ({
              playerId: side.playerIds[0],
              name: side.playerNames[0],
              leaguePoints: side.leaguePoints ?? 0,
              played: 1,
              wins: side.placement === 1 ? 1 : 0,
              winRate: side.placement === 1 ? 100 : 0,
              average: side.leaguePoints ?? 0,
              rating: 1000,
              streak: side.placement === 1 ? 1 : -1,
            }))
        : [],
    games: [],
  });

  return async (page: Page) => {
    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname))
        return route.continue();
      if (url.origin !== ORIGIN) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const path = url.pathname;
      const method = request.method();
      if (path === '/api/board/9/games' && method === 'POST') {
        const game = {
          id: 301,
          name: 'Chinchón',
          templateKey: 'chinchon',
          sheet: 'ROUND_POINTS',
          rules: chinchon.rules,
          played: 0,
          lastPlayedAt: null,
        };
        games.push(game);
        return route.fulfill({ status: 201, json: game });
      }
      if (path === '/api/board/9/matches' && method === 'POST') {
        const body = request.postDataJSON() as { sides: number[][] };
        sides = body.sides.map((playerIds, seat) => ({ id: 700 + seat, seat, playerIds }));
        match = {
          id: 501,
          leagueId: 9,
          leagueName: 'Los viernes',
          nightId: 1,
          playedOn: '2026-12-04',
          number: 1,
          gameId: 301,
          gameName: 'Chinchón',
          sheet: 'ROUND_POINTS',
          rules: chinchon.rules,
          fields: {},
          tournamentRound: null,
          startedAt: '2026-12-04T20:00:00Z',
        };
        return route.fulfill({ status: 201, json: view() });
      }
      if (path === '/api/board/9/matches/501/entries' && method === 'POST') {
        const body = request.postDataJSON() as { values: FakeEntry['values'] };
        entries.push({
          id: 900 + entries.length,
          number: entries.length + 1,
          set: null,
          note: null,
          values: body.values,
          createdAt: '2026-12-04T20:10:00Z',
        });
        return route.fulfill({ status: 201, json: view() });
      }
      if (path === '/api/board/9/matches/501/finish') {
        status = 'FINISHED';
        return route.fulfill({ json: view() });
      }
      const responses: Record<string, unknown> = {
        '/api/auth/session/refresh': { token: 'local-fixture' },
        '/api/users/me': {
          userId: 7,
          participantName: 'Ana',
          profileSetupCompleted: true,
          lastSelectedGroupId: 9,
          avatarUrl: null,
        },
        '/api/groups/9': group,
        '/api/groups/mine': [group],
        '/api/board': [
          { id: 9, name: 'Los viernes', admin: true, players: 3, matches: 0, playing: 0 },
        ],
        '/api/board/9': league(),
        '/api/board/catalog': [chinchon],
        '/api/board/9/matches/501': match ? view() : null,
        '/api/board/9/standings': standings(),
        '/api/matches/radar': { live: [], last: [], next: [] },
      };
      return route.fulfill({ json: responses[path] ?? [] });
    });
  };
}

test('una noche de chinchón: elegir juego, apuntar, terminar y verlo en el ranking (móvil)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await page.addInitScript(() => {
    localStorage.setItem('has_session', '1');
    localStorage.setItem('my_prediction_name', 'Ana');
    localStorage.setItem('userId', '7');
    localStorage.setItem('activeGroupId', '9');
    localStorage.setItem('passkey_prompt_answered:7', '1');
    localStorage.setItem('push_prompt_v2:7', String(Date.now()));
  });
  await fakeBoard()(page);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Los viernes' })).toBeVisible();
  await page.getByRole('link', { name: 'Nueva partida' }).click();

  // Sin juegos: se busca en el catálogo por alias, sin tilde.
  await page.getByLabel('Buscar juego').fill('chinchon');
  await page.getByRole('button', { name: /^Chinchón/ }).click();
  await expect(page.getByRole('radio', { name: 'Chinchón' })).toBeChecked();

  // Ana sale marcada; se añaden Bea y Carlos y se empieza.
  await page.getByRole('button', { name: 'Añadir jugadores' }).click();
  await page.getByRole('button', { name: 'Bea' }).click();
  await page.getByRole('button', { name: 'Carlos' }).click();
  await page.getByRole('button', { name: /^Listo/ }).click();
  await page.getByRole('button', { name: 'Empezar' }).click();
  await expect(page).toHaveURL(/\/partida\?m=501$/);

  // Dos rondas: el Enter salta al siguiente y en el último apunta.
  await page.getByLabel('Puntos de Ana').fill('10');
  await page.getByLabel('Puntos de Ana').press('Enter');
  await expect(page.getByLabel('Puntos de Bea')).toBeFocused();
  await page.getByLabel('Puntos de Bea').fill('25');
  await page.getByLabel('Puntos de Carlos').fill('4');
  // El robot llega antes de 400 ms al sitio donde estaba «Empezar»: contaría como doble toque.
  await page.waitForTimeout(450);
  await page.getByRole('button', { name: 'Apuntar' }).click();
  await expect(page.getByLabel('Carlos: 4')).toBeVisible();
  await page.getByLabel('Puntos de Ana').fill('3');
  await page.getByLabel('Puntos de Bea').fill('8');
  await page.getByLabel('Puntos de Carlos').fill('20');
  await page.getByLabel('Puntos de Carlos').press('Enter');
  await expect(page.getByLabel('Ana: 13')).toBeVisible();
  // Cabecera, dos rondas y la fila de totales.
  await expect(page.getByRole('row')).toHaveCount(4);

  // «Terminar» cae donde estaba «Apuntar»: tan seguido, la app lo toma por un doble toque.
  await page.waitForTimeout(450);
  await page.getByRole('button', { name: 'Terminar partida' }).click();
  await expect(page.getByText('Gana Ana')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revancha' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto('/ranking');
  await expect(page.getByRole('list', { name: 'Podio de la liga por puntos' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Ana/ })).toContainText('3');
});
