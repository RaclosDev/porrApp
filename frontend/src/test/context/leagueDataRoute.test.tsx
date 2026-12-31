import { act, renderHook, waitFor } from '@testing-library/react';
import { queryKeys } from '../../services/queryKeys';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAllLeagueData } from './useAllLeagueData';
import { useLeagueDataEffects } from '../../context/leagueEffects';
import {
  routeUsesLeagueData,
  routeUsesMatches,
  trackRoutePath,
} from '../../context/leagueDataRoute';
import { readLeagueHint, rememberLeagueHint } from '../../services/leagueKindHint';
import { LEAGUE_HINT_KEY } from '../../services/sessionHint';
import { useAppStore } from '../../store/useAppStore';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import { game } from '../fixtures';
import { group, participantScore } from './fixtures';

vi.mock('../../services/api', () => ({
  getAuthToken: () => null,
  fetchMyGroups: vi.fn(),
  fetchFeaturedGroup: vi.fn().mockResolvedValue({ id: 1, name: 'Liga abierta' }),
  fetchGroup: vi.fn(),
  fetchMatches: vi.fn(),
  fetchMatchRadar: vi.fn(),
  fetchPredictions: vi.fn(),
  fetchLeaderboard: vi.fn(),
  fetchLeaderboardMatchdays: vi.fn(),
  fetchTournamentStandings: vi.fn().mockResolvedValue({}),
  fetchTournamentGroupOdds: vi.fn().mockResolvedValue({}),
  fetchTournamentTopScorers: vi.fn().mockResolvedValue([]),
  updateUserPreferences: vi.fn().mockResolvedValue({}),
}));

describe('routeUsesLeagueData', () => {
  it.each([
    '/privacidad',
    '/aviso-legal',
    '/crear-liga',
    '/marcador/nuevo',
    '/poker/nueva',
    '/torneos/nuevo',
    '/linkedin',
    '/gestion-7k2q',
    '/ver/abc123',
    '/resumen/abc123',
    '/privacidad/',
  ])('%s no usa los partidos ni el ranking de la liga activa', (path) => {
    expect(routeUsesLeagueData(path)).toBe(false);
  });

  it.each([
    '/',
    '/radar',
    '/ranking',
    '/jornadas',
    '/mis-ligas',
    '/poker/mesa',
    '/partida',
    '/torneos/5',
    '/join/ABC',
    '/login',
  ])('%s sí (o no se toca)', (path) => {
    expect(routeUsesLeagueData(path)).toBe(true);
  });
});

describe('routeUsesMatches', () => {
  it.each(['/ranking', '/ranking/', '/jornadas', '/tabla', '/mis-ligas', '/privacidad'])(
    '%s no los enseña',
    (path) => expect(routeUsesMatches(path)).toBe(false),
  );
  it.each(['/', '/radar', '/bracket', '/grupos'])('%s sí', (path) =>
    expect(routeUsesMatches(path)).toBe(true),
  );
});

const wrapperFor = (client: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

describe('datos de la liga según la pantalla', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    trackRoutePath('/');
    useAppStore.setState({
      activeGroupId: '10',
      activeCompetitionId: 2,
      isAuthenticated: true,
      isDemoMode: false,
      userId: '7',
    });
    vi.mocked(api.fetchMyGroups).mockResolvedValue([
      group({ id: 10, competitionId: 2, poolFormat: 'MATCH_DAY' }),
    ]);
    vi.mocked(api.fetchGroup).mockResolvedValue(
      group({ id: 10, competitionId: 2, poolFormat: 'MATCH_DAY' }),
    );
    vi.mocked(api.fetchMatches).mockResolvedValue([game({ id: 101 })]);
    vi.mocked(api.fetchMatchRadar).mockResolvedValue({ live: [], last: [], next: [] });
    vi.mocked(api.fetchLeaderboard).mockResolvedValue([participantScore()]);
    vi.mocked(api.fetchLeaderboardMatchdays).mockResolvedValue([]);
  });

  it('mientras llega la liga, la de la lista ya dice su clase exacta', async () => {
    // Sin «knockoutDraw» se colaba un momento la pantalla de un cuadro fijo.
    vi.mocked(api.fetchMyGroups).mockResolvedValue([
      group({
        id: 10,
        competitionId: 3,
        formatType: 'TOURNAMENT',
        poolFormat: 'KNOCKOUTS_ONLY',
        knockoutDraw: true,
      }),
    ]);
    vi.mocked(api.fetchGroup).mockReturnValue(new Promise(() => {}));
    const { result } = mount();
    await waitFor(() => expect(result.current.activeCompetitionId).toBe(3));
    expect(result.current.leagueKind).toBe('knockoutDraw');
  });

  it('un fallo del servidor al pedir la liga no la cierra si está en la lista; un 403 sí', async () => {
    vi.mocked(api.fetchGroup).mockRejectedValue(new ApiError(500, 'caído'));
    const client = newClient();
    const down = mount(client);
    await waitFor(() => expect(client.getQueryState(queryKeys.group('10'))?.status).toBe('error'));
    await waitFor(() => expect(down.result.current.leagueKind).toBe('matchday'));
    expect(down.result.current.groupError).toBeNull();
    down.unmount();

    vi.mocked(api.fetchGroup).mockRejectedValue(new ApiError(403, 'fuera'));
    const out = mount();
    await waitFor(() => expect(out.result.current.leagueKind).toBe('error'));
  });

  const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const mount = (client = newClient()) =>
    renderHook(
      () => {
        useLeagueDataEffects();
        return useAllLeagueData();
      },
      { wrapper: wrapperFor(client) },
    );

  it('en una pantalla que no los usa no pide los partidos, el radar ni el ranking', async () => {
    trackRoutePath('/crear-liga');
    const { result } = mount();
    await waitFor(() => expect(result.current.userGroups).toHaveLength(1));
    await waitFor(() => expect(result.current.leagueKind).toBe('matchday'));
    expect(api.fetchMatches).not.toHaveBeenCalled();
    expect(api.fetchMatchRadar).not.toHaveBeenCalled();
    expect(api.fetchLeaderboard).not.toHaveBeenCalled();
    expect(api.fetchLeaderboardMatchdays).not.toHaveBeenCalled();
    // La cabecera y la navegación siguen sabiendo la liga y su clase.
    expect(result.current.activeGroupName).toBeTruthy();
  });

  it('al volver a una pantalla de la liga los pide', async () => {
    trackRoutePath('/privacidad');
    const { result } = mount();
    await waitFor(() => expect(result.current.leagueKind).toBe('matchday'));
    expect(api.fetchMatches).not.toHaveBeenCalled();

    act(() => trackRoutePath('/'));
    await waitFor(() => expect(result.current.allGames).toHaveLength(1));
    expect(api.fetchMatchRadar).toHaveBeenCalledTimes(1);
    expect(api.fetchLeaderboard).toHaveBeenCalledTimes(1);
    expect(api.fetchLeaderboardMatchdays).toHaveBeenCalledTimes(1);
  });

  it('en una pantalla de la liga los pide todos, como siempre', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.allGames).toHaveLength(1));
    expect(api.fetchMatches).toHaveBeenCalledTimes(1);
    expect(api.fetchMatchRadar).toHaveBeenCalledTimes(1);
    expect(api.fetchLeaderboard).toHaveBeenCalledTimes(1);
    expect(api.fetchLeaderboardMatchdays).toHaveBeenCalledTimes(1);
  });

  it('guarda la clase de la liga como pista y corrige una pista equivocada', async () => {
    rememberLeagueHint('10', 'poker');
    const { result } = mount();
    await waitFor(() => expect(result.current.leagueKind).toBe('matchday'));
    await waitFor(() => expect(readLeagueHint('10')).toBe('other'));
    expect(localStorage.getItem(LEAGUE_HINT_KEY)).toContain('"groupId":"10"');
  });

  it('no guarda pista en la demo', async () => {
    useAppStore.setState({ isDemoMode: true });
    const { result } = mount();
    await waitFor(() => expect(result.current.leagueKind).toBe('matchday'));
    expect(readLeagueHint('10')).toBeNull();
  });
});
