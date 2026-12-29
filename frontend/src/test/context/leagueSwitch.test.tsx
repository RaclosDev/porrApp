import { ApiError } from '../../services/apiError';
import { group, participantScore, predictionSummary } from './fixtures';
import { game } from '../fixtures';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRefreshLeague } from '../../context/leagueData';
import { useAllLeagueData } from './useAllLeagueData';
import { useAppStore, defaultBracketState } from '../../store/useAppStore';
import * as api from '../../services/api';

vi.mock('../../services/api', () => ({
  getAuthToken: () => null,
  fetchMyGroups: vi.fn(),
  fetchFeaturedGroup: vi.fn().mockResolvedValue({ id: 1, name: 'Liga abierta' }),
  fetchGroup: vi.fn(),
  fetchMatches: vi.fn(),
  fetchMatchRadar: vi.fn(),
  fetchPredictions: vi.fn(),
  fetchLeaderboard: vi.fn(),
  fetchTournamentStandings: vi.fn().mockResolvedValue({}),
  fetchTournamentGroupOdds: vi.fn().mockResolvedValue({}),
  fetchTournamentTopScorers: vi.fn().mockResolvedValue([]),
  updateUserPreferences: vi.fn().mockResolvedValue({}),
}));

describe('league switching', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useAppStore.setState({
      activeGroupId: '10',
      activeCompetitionId: 2,
      isAuthenticated: true,
      userId: '7',
    });
    vi.mocked(api.fetchMyGroups).mockResolvedValue([
      group({ id: 10, competitionId: 2, poolFormat: 'MATCH_DAY' }),
      group({ id: 20, competitionId: 3, poolFormat: 'MATCH_DAY' }),
    ]);
    vi.mocked(api.fetchGroup).mockImplementation((id) =>
      id === '10'
        ? Promise.resolve(group({ id: 10, competitionId: 2, poolFormat: 'MATCH_DAY' }))
        : new Promise(() => {}),
    );
    vi.mocked(api.fetchMatches).mockImplementation((id) =>
      id === 2 ? Promise.resolve([game({ id: 101, home: 'Liga A' })]) : new Promise(() => {}),
    );
    vi.mocked(api.fetchPredictions).mockImplementation((id) =>
      id === '10' ? Promise.resolve([predictionSummary()]) : new Promise(() => {}),
    );
    vi.mocked(api.fetchLeaderboard).mockImplementation((id) =>
      id === '10' ? Promise.resolve([participantScore()]) : new Promise(() => {}),
    );
    vi.mocked(api.fetchMatchRadar).mockImplementation((id) =>
      id === 2
        ? Promise.resolve({ live: [game({ id: 101 })], last: [], next: [] })
        : new Promise(() => {}),
    );
  });

  const mount = (
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    }),
  ) => {
    return renderHook(() => useAllLeagueData(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
  };

  it('no da por vacía la lista de ligas mientras la repite tras un fallo', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(api.fetchMyGroups).mockRejectedValueOnce(new ApiError(503, 'caído'));
    const { result } = mount(client);
    await waitFor(() => expect(result.current.userGroupsFailed).toBe(true));
    vi.mocked(api.fetchMyGroups).mockImplementation(() => new Promise(() => {}));
    act(() => void client.refetchQueries({ queryKey: ['myGroups'] }));
    await waitFor(() => expect(result.current.userGroupsFailed).toBe(false));
    // «Cargada» y sin ligas llevaría a Mis ligas a quien estaba en otra pantalla.
    expect(result.current.userGroupsLoaded).toBe(false);
  });

  it('never shows the previous competition, predictions or leaderboard while the next loads', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.allGames).toHaveLength(1));
    act(() => result.current.changeGroup('20'));
    expect(result.current.activeCompetitionId).toBe(3);
    expect(result.current.activeGroupPoolFormat).toBe('MATCH_DAY');
    expect(result.current.allGames).toEqual([]);
    expect(result.current.participantsHashes).toEqual([]);
    expect(result.current.leaderboardData).toEqual([]);
    expect(result.current.matchRadar.live).toEqual([]);
  });

  it('knows the competition of the next league before it loads, so it is not shown as the World Cup', async () => {
    vi.mocked(api.fetchMyGroups).mockResolvedValue([
      group({ id: 10, competitionId: 2, poolFormat: 'MATCH_DAY' }),
      group({
        id: 30,
        competitionId: 19,
        formatType: 'TOURNAMENT',
        competitionExternalId: 'lol.worlds',
      }),
    ]);
    const { result } = mount();
    await waitFor(() => expect(result.current.allGames).toHaveLength(1));
    act(() => result.current.changeGroup('30'));
    expect(result.current.loadingGroup).toBe(false);
    expect(result.current.activeCompetitionExternalId).toBe('lol.worlds');
  });

  it('waits for unknown league metadata instead of assuming a bracket or the previous competition', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.allGames).toHaveLength(1));
    act(() => result.current.changeGroup('99'));
    expect(result.current.loadingGroup).toBe(true);
    expect(result.current.activeGroupPoolFormat).toBeNull();
    expect(result.current.activeCompetitionId).toBeNull();
    expect(result.current.allGames).toEqual([]);
    expect(api.fetchMatches).not.toHaveBeenCalledWith(null);
  });

  it.each([0, 503, 403, 404])(
    'keeps cached league data only for transient refresh errors (%s)',
    async (status) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { result } = renderHook(() => useAllLeagueData(), {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });
      await waitFor(() => expect(client.getQueryData(['group', '10'])).toBeDefined());
      const error = new ApiError(status, 'No disponible');
      vi.mocked(api.fetchGroup).mockRejectedValue(error);
      await act(async () => {
        await client.refetchQueries({ queryKey: ['group', '10'], exact: true });
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(client.getQueryState(['group', '10'])?.error).toBeTruthy();
      expect(result.current.groupError).toBe(status === 0 || status >= 500 ? null : error);
      expect(result.current.loadingGroup).toBe(false);
      expect(result.current.activeCompetitionId).toBe(2);
      expect(result.current.activeGroupPoolFormat).toBe('MATCH_DAY');
    },
  );

  it('refreshing only invalidates the active league queries', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useRefreshLeague(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await act(() => result.current());
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).not.toContain(undefined);
    expect(keys).toContainEqual(['predictions', '10']);
    expect(keys).toContainEqual(['leaderboard', '10']);
    expect(
      keys.some((k) =>
        ['worldCupStandings', 'matches', 'worldCupGroupOdds', 'worldCupTopScorers'].includes(
          String(k?.[0]),
        ),
      ),
    ).toBe(false);
  });

  it('flushes the outgoing bracket draft and resets league-specific selections immediately', () => {
    const bracket = { ...defaultBracketState, champion: { name: 'España' } };
    useAppStore.setState({
      bracketState: bracket,
      viewerPredictionId: 123,
      topScorer: 'Player',
    });
    useAppStore.getState().changeGroup('20');
    expect(JSON.parse(localStorage.getItem('draft_bracket_u7_g10') ?? '{}').champion.name).toBe(
      'España',
    );
    expect(useAppStore.getState()).toMatchObject({
      activeCompetitionId: null,
      viewerPredictionId: null,
      topScorer: '',
    });
    useAppStore.getState().changeGroup('10');
    expect(useAppStore.getState().bracketState.champion?.name).toBe('España');
  });

  it('al llegar el cierre, la liga pasa sola a cerrada con una sola petición; si se aplaza, sigue abierta', async () => {
    vi.useFakeTimers();
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    const liga = (lockDate: string, isLocked = false) =>
      group({ id: 10, competitionId: 2, poolFormat: 'FULL_BRACKET', lockDate, isLocked });
    const first = at(10_000);
    const later = at(100_000);
    vi.mocked(api.fetchGroup)
      .mockReset()
      .mockResolvedValueOnce(liga(first))
      .mockResolvedValueOnce(liga(later))
      .mockResolvedValue(liga(later, true));
    const { result, unmount } = mount();
    await act(() => vi.advanceTimersByTimeAsync(9_000));
    expect(api.fetchGroup).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(result.current.activeGroupIsLocked).toBe(false);
    expect(api.fetchGroup).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    expect(result.current.activeGroupIsLocked).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(600_000));
    expect(api.fetchGroup).toHaveBeenCalledTimes(3);
    unmount();
    vi.useRealTimers();
  });
});
