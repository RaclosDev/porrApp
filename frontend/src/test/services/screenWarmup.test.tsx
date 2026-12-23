import { appState } from '../context/leagueDataMock';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LeagueOnly from '../../components/league/LeagueOnly';
import { ApiError } from '../../services/apiError';
import { rememberLeagueHint, type LeagueNeeds } from '../../services/leagueKindHint';
import { SESSION_HINT_KEY } from '../../services/sessionHint';
import { queryKeys } from '../../services/queryKeys';

const loaded = vi.hoisted(() => ({ pages: [] as string[] }));
const context = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(() => context.value as never);
vi.mock('../../components/LeagueLoadState', () => ({ default: () => <p>cargando</p> }));
vi.mock('../../services/http', async (original) => ({
  ...(await original<typeof import('../../services/http')>()),
  whenSessionRestored: () => null,
}));
vi.mock('../../services/endpoints/poker', async (original) => ({
  ...(await original<typeof import('../../services/endpoints/poker')>()),
  fetchPokerLeague: vi.fn(),
  fetchPokerHistory: vi.fn(),
}));
vi.mock('../../services/endpoints/board', async (original) => ({
  ...(await original<typeof import('../../services/endpoints/board')>()),
  fetchBoardLeague: vi.fn(),
  fetchMatch: vi.fn(),
  fetchStandings: vi.fn(),
  fetchHistory: vi.fn(),
}));

vi.mock('../../services/endpoints/tournament', async (original) => ({
  ...(await original<typeof import('../../services/endpoints/tournament')>()),
  fetchMatches: vi.fn().mockResolvedValue([]),
  fetchMatchRadar: vi.fn().mockResolvedValue({}),
}));

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

/** Cada prueba con sus módulos nuevos: así se ve qué trozos de pantalla se descargan. */
async function fresh() {
  vi.resetModules();
  vi.doMock('../../pages/PokerLeague', () => {
    loaded.pages.push('PokerLeague');
    return { default: () => null };
  });
  vi.doMock('../../pages/BoardMatchPage', () => {
    loaded.pages.push('BoardMatchPage');
    return { default: () => null };
  });
  vi.doMock('../../pages/BoardRanking', () => {
    loaded.pages.push('BoardRanking');
    return { default: () => null };
  });
  const poker = await import('../../services/endpoints/poker');
  const board = await import('../../services/endpoints/board');
  const warm = await import('../../services/screenWarmup');
  vi.mocked(poker.fetchPokerLeague).mockResolvedValue({} as never);
  vi.mocked(poker.fetchPokerHistory).mockResolvedValue([]);
  vi.mocked(board.fetchBoardLeague).mockResolvedValue({} as never);
  vi.mocked(board.fetchMatch).mockResolvedValue({} as never);
  vi.mocked(board.fetchStandings).mockResolvedValue({} as never);
  return {
    warmUpScreen: warm.warmUpScreen,
    fetchPokerLeague: poker.fetchPokerLeague,
    fetchPokerHistory: poker.fetchPokerHistory,
    fetchBoardLeague: board.fetchBoardLeague,
    fetchMatch: board.fetchMatch,
    fetchStandings: board.fetchStandings,
  };
}

let w: Awaited<ReturnType<typeof fresh>>;

beforeEach(async () => {
  loaded.pages.length = 0;
  localStorage.clear();
  localStorage.setItem(SESSION_HINT_KEY, '1');
  localStorage.setItem('activeGroupId', '3');
  w = await fresh();
});

describe('liga de predicciones', () => {
  const start = async (pathname: string, needs: LeagueNeeds) => {
    rememberLeagueHint('3', 'other', needs);
    const client = newClient();
    w.warmUpScreen({ pathname, search: '' }, client);
    await flush();
    return client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey[0]);
  };

  it('en el inicio pide a la vez el ranking, las jornadas y los partidos de su competición', async () => {
    const asked = await start('/', { competitionId: 2, ranking: true, matchdays: true });
    expect(asked).toEqual(
      expect.arrayContaining(['leaderboard', 'leaderboardMatchdays', 'matches', 'radar']),
    );
    // Sin saber que la portada enseña la tabla o partidos elegidos, no se piden.
    expect(asked).not.toContain('competitionStandings');
    expect(asked).not.toContain('matchdayFixtures');
  });

  it('en el inicio pide también tu resumen, tus predicciones, la tabla y los partidos elegidos', async () => {
    const asked = await start('/', {
      competitionId: 2,
      ranking: true,
      matchdays: true,
      standings: true,
      ownRound: true,
    });
    expect(asked).toEqual(
      expect.arrayContaining([
        'myGroups',
        'myPredictions',
        'competitionStandings',
        'matchdayFixtures',
      ]),
    );
  });

  it.each(['/ranking', '/jornadas'])('en %s no pide los partidos: no los enseña', async (path) => {
    const asked = await start(path, { competitionId: 2, ranking: true, matchdays: true });
    expect(asked.sort()).toEqual(['leaderboard', 'leaderboardMatchdays', 'radar']);
  });

  it('con partidos propios no pide los de ninguna competición', async () => {
    const asked = await start('/', { competitionId: null, ranking: true, matchdays: false });
    expect(asked.sort()).toEqual(['leaderboard', 'myGroups', 'myPredictions']);
  });

  it('en una pantalla que no los usa no pide nada', async () => {
    expect(
      await start('/crear-liga', { competitionId: 2, ranking: true, matchdays: true }),
    ).toEqual([]);
  });
});

describe('warmUpScreen', () => {
  it('con la pista de póker pide el código de la pantalla y su liga sin esperar a la liga', async () => {
    rememberLeagueHint('3', 'poker');
    const client = newClient();
    w.warmUpScreen({ pathname: '/poker/mesa', search: '' }, client);
    await flush();
    expect(w.fetchPokerLeague).toHaveBeenCalledWith('3');
    // La mesa solo pide el histórico con un torneo empezado: eso lo sabe la pantalla.
    expect(w.fetchPokerHistory).not.toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.poker('3'))).toEqual({});
    expect(loaded.pages).toContain('PokerLeague');
  });

  it('en el histórico de póker pide también el histórico', async () => {
    rememberLeagueHint('3', 'poker');
    w.warmUpScreen({ pathname: '/poker/historico', search: '' }, newClient());
    await flush();
    expect(w.fetchPokerLeague).toHaveBeenCalledWith('3');
    expect(w.fetchPokerHistory).toHaveBeenCalledWith('3');
  });

  it('en una partida con ?m= pide la liga y la hoja de esa partida', async () => {
    localStorage.setItem('activeGroupId', '1');
    rememberLeagueHint('1', 'scoreboard');
    w.warmUpScreen({ pathname: '/partida', search: '?m=4' }, newClient());
    await flush();
    expect(w.fetchBoardLeague).toHaveBeenCalledWith('1');
    expect(w.fetchMatch).toHaveBeenCalledWith('1', '4');
    expect(loaded.pages).toContain('BoardMatchPage');
  });

  it('en el inicio de una liga de juegos pide la liga y sus posiciones', async () => {
    localStorage.setItem('activeGroupId', '1');
    rememberLeagueHint('1', 'scoreboard');
    w.warmUpScreen({ pathname: '/', search: '' }, newClient());
    await flush();
    expect(w.fetchBoardLeague).toHaveBeenCalledWith('1');
    expect(w.fetchStandings).toHaveBeenCalledWith('1');
    expect(w.fetchPokerLeague).not.toHaveBeenCalled();
  });

  it('el ranking de una liga de juegos descarga su trozo; el de las demás, no', async () => {
    rememberLeagueHint('3', 'scoreboard');
    w.warmUpScreen({ pathname: '/ranking', search: '' }, newClient());
    await flush();
    expect(loaded.pages).toContain('BoardRanking');
    expect(w.fetchBoardLeague).toHaveBeenCalledWith('3');
    expect(w.fetchStandings).toHaveBeenCalledWith('3');

    loaded.pages.length = 0;
    rememberLeagueHint('3', 'other', { competitionId: 2, ranking: true, matchdays: true });
    w.warmUpScreen({ pathname: '/ranking', search: '' }, newClient());
    await flush();
    expect(loaded.pages).not.toContain('BoardRanking');
  });

  it('sin pista descarga el código que la dirección delata, pero no pide datos', async () => {
    w.warmUpScreen({ pathname: '/poker/mesa', search: '' }, newClient());
    await flush();
    expect(loaded.pages).toContain('PokerLeague');
    expect(w.fetchPokerLeague).not.toHaveBeenCalled();
  });

  it('si la pista dice que la liga es de otra clase, no pide ni el código ni los datos', async () => {
    rememberLeagueHint('3', 'scoreboard');
    w.warmUpScreen({ pathname: '/poker/mesa', search: '' }, newClient());
    await flush();
    expect(loaded.pages).not.toContain('PokerLeague');
    expect(w.fetchPokerLeague).not.toHaveBeenCalled();
  });

  it('la pista de otra liga no vale: no se pide nada con el id de una liga ajena', async () => {
    rememberLeagueHint('9', 'poker');
    w.warmUpScreen({ pathname: '/poker/mesa', search: '' }, newClient());
    await flush();
    expect(w.fetchPokerLeague).not.toHaveBeenCalled();
    expect(w.fetchPokerLeague).not.toHaveBeenCalledWith('9');
  });

  it.each([
    ['sin sesión en el dispositivo', () => localStorage.removeItem(SESSION_HINT_KEY)],
    ['en la demo', () => localStorage.setItem('isDemoMode', 'true')],
    ['sin liga activa', () => localStorage.removeItem('activeGroupId')],
  ])('no hace nada %s', async (_name, setUp) => {
    rememberLeagueHint('3', 'poker');
    setUp();
    w.warmUpScreen({ pathname: '/poker/mesa', search: '' }, newClient());
    await flush();
    expect(w.fetchPokerLeague).not.toHaveBeenCalled();
    expect(loaded.pages).not.toContain('PokerLeague');
  });

  it('con ?group= la pantalla cambia de liga: no pide la guardada', async () => {
    rememberLeagueHint('3', 'poker');
    w.warmUpScreen({ pathname: '/', search: '?group=8' }, newClient());
    await flush();
    expect(w.fetchPokerLeague).not.toHaveBeenCalled();
  });

  it('una pista equivocada no enseña la pantalla ni deja datos de otra liga: manda la liga real', async () => {
    // La pista dice póker, pero la liga 3 ya no lo es (o el servidor no deja entrar).
    rememberLeagueHint('3', 'poker');
    vi.mocked(w.fetchPokerLeague).mockRejectedValue(new ApiError(404, 'No existe'));
    const client = newClient();
    w.warmUpScreen({ pathname: '/poker/mesa', search: '' }, client);
    await flush();
    // Solo se pidió la liga activa de este dispositivo, y su fallo no se guarda como datos.
    expect(vi.mocked(w.fetchPokerLeague).mock.calls).toEqual([['3']]);
    expect(client.getQueryData(queryKeys.poker('3'))).toBeUndefined();

    context.value = { leagueKind: 'scoreboard', activeGroupId: '3' };
    render(
      <MemoryRouter initialEntries={['/poker/mesa']}>
        <Routes>
          <Route path="/" element={<p>inicio</p>} />
          <Route
            path="/poker/mesa"
            element={<LeagueOnly kind="poker">{(id) => <p>mesa de la liga {id}</p>}</LeagueOnly>}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('inicio')).toBeInTheDocument();
    expect(screen.queryByText(/mesa de la liga/)).not.toBeInTheDocument();
  });
});
