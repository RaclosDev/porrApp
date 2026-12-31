import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LEAGUE_RELOAD_EVERY_MS,
  INVALIDATION_JITTER_MS,
  reconnectDelay,
  RESUME_CHECK_MS,
  useWebSocket,
} from '../../hooks/useWebSocket';
import {
  LIVE_OFFLINE_POLL_MS,
  LIVE_SAFETY_POLL_MS,
  useLivePollInterval,
} from '../../services/socketStatus';
import { leagueKeys } from '../../services/leagueKeys';
import { queryKeys } from '../../services/queryKeys';
import { setAuthToken } from '../../services/http';
import { useAppStore } from '../../store/useAppStore';

vi.mock('react-hot-toast', () => ({ default: vi.fn() }));

/** Tiempo tras el que se ha aplicado seguro cualquier invalidación diferida. */
const FLUSH_MS = 100 + INVALIDATION_JITTER_MS;

class FakeSocket {
  static last: FakeSocket | null = null;
  static OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    FakeSocket.last = this;
  }
  sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  close() {}
}

describe('useWebSocket', () => {
  let client: QueryClient;
  let invalidated: unknown[][];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    client = new QueryClient();
    invalidated = [];
    vi.spyOn(client, 'invalidateQueries').mockImplementation(async (filters) => {
      invalidated.push([...(filters?.queryKey ?? [])]);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const send = (msg: object) => FakeSocket.last!.onmessage!({ data: JSON.stringify(msg) });

  const open = () => {
    renderHook(() => useWebSocket(client));
    const socket = FakeSocket.last!;
    socket.readyState = FakeSocket.OPEN;
    act(() => socket.onopen!());
    return socket;
  };

  it('al volver a la app con el canal mudo abre otro y pone los datos al día', () => {
    const dead = open();
    document.dispatchEvent(new Event('visibilitychange'));
    act(() => vi.advanceTimersByTime(RESUME_CHECK_MS));
    expect(FakeSocket.last).not.toBe(dead);
    FakeSocket.last!.readyState = FakeSocket.OPEN;
    act(() => FakeSocket.last!.onopen!());
    expect(invalidated).toContainEqual(['leaderboard']);
  });

  it('al reabrir el canal pone al día todo lo que otra persona puede haber cambiado', () => {
    // Catálogos, lo que solo cambia uno mismo y lo que ya se vuelve a pedir solo.
    const LEFT_OUT = [
      'competitions',
      'boardCatalog',
      'boardWatch',
      'yearRecap',
      'featuredGroup',
      'recentPushNotifications',
      'copyTargets',
      'tournamentFormat',
      'competitionPlayers',
      'invitation',
      'admin',
      'selectableMatches',
      'leaderboardFinal',
    ];
    const names = [
      ...Object.values(queryKeys).map((key) => (key as () => readonly unknown[])()[0]),
      ...leagueKeys(1, { customCompetition: true, competitionId: 2 } as never).map(
        ([name]) => name,
      ),
    ];
    const socket = open();
    act(() => socket.onclose!());
    act(() => FakeSocket.last!.onopen!());
    const asked = invalidated.map(([name]) => name);
    expect(
      names.filter((name) => !asked.includes(name) && !LEFT_OUT.includes(String(name))),
    ).toEqual([]);
    expect(asked.filter((name) => LEFT_OUT.includes(String(name)))).toEqual([]);
  });

  it('si el canal contesta al volver, sigue el mismo y no se vuelve a pedir nada', () => {
    const alive = open();
    document.dispatchEvent(new Event('visibilitychange'));
    send({ type: 'PONG' });
    act(() => vi.advanceTimersByTime(RESUME_CHECK_MS));
    expect(FakeSocket.last).toBe(alive);
    expect(invalidated).toEqual([]);
  });

  it('el token va en cuanto existe, sin esperar al latido, y recarga las ligas en directo una vez', () => {
    const socket = open();
    const auths = () =>
      socket.sent.map((data) => JSON.parse(data)).filter(({ type }) => type === 'AUTH');
    expect(auths()).toEqual([{ type: 'AUTH', token: null }]);
    act(() => setAuthToken('uno'));
    expect(auths()[1]).toEqual({ type: 'AUTH', token: 'uno' });
    expect(invalidated).toEqual([['trackers'], ['poker']]);
    // Rotar el token lo reenvía, pero no vuelve a pedir nada; cerrar la sesión deja el canal anónimo.
    act(() => setAuthToken('dos'));
    act(() => setAuthToken(null));
    expect(auths().slice(2)).toEqual([
      { type: 'AUTH', token: 'dos' },
      { type: 'AUTH', token: null },
    ]);
    expect(invalidated).toHaveLength(2);
  });

  it('dos latidos seguidos sin contestar cambian el canal; contestando, no', () => {
    const socket = open();
    for (let i = 0; i < 6; i++) {
      act(() => vi.advanceTimersByTime(10_000));
      send({ type: 'PONG' });
    }
    expect(FakeSocket.last).toBe(socket);
    act(() => vi.advanceTimersByTime(30_000));
    expect(FakeSocket.last).not.toBe(socket);
  });

  it.each(['DATA_UPDATED', 'MATCH_SCORE_UPDATED'])(
    '%s invalida solo claves que existen, incluido el cuadro oficial',
    (type) => {
      renderHook(() => useWebSocket(client));
      send({ type, matchId: 1, homeScore: 1, awayScore: 0, status: 'IN_PLAY' });
      act(() => vi.advanceTimersByTime(FLUSH_MS));

      expect(invalidated).toContainEqual(['radar']);
      expect(invalidated).toContainEqual(['tournamentOfficialBracket']);
      expect(invalidated).toContainEqual(['matchFriendPredictions']);
      expect(invalidated).toContainEqual(['leaderboard']);
      // Los Grandes Premios de la Fórmula 1 llegan en segundo plano tras crear la liga.
      expect(invalidated).toContainEqual(['grandPrix']);
      for (const ghost of ['myPredictions', 'missingRoundUsers', 'matchRadar']) {
        expect(invalidated).not.toContainEqual([ghost]);
      }
    },
  );

  it('DATA_UPDATED de una competición que no sigo solo refresca las vistas de esa competición', () => {
    client.setQueryData(['myGroups', true], [{ id: 10, competitionId: 5 }]);
    renderHook(() => useWebSocket(client));
    send({ type: 'DATA_UPDATED', competitionIds: [8] });
    act(() => vi.advanceTimersByTime(FLUSH_MS));

    expect(invalidated).toContainEqual(['radar', 8]);
    expect(invalidated).toContainEqual(['matches', 8]);
    expect(invalidated).toContainEqual(['competitionStandings', 8]);
    expect(invalidated).not.toContainEqual(['leaderboard']);
    expect(invalidated).not.toContainEqual(['predictions']);
    expect(invalidated).not.toContainEqual(['radar']);
  });

  it('DATA_UPDATED de una competición de mis ligas, también de las añadidas, lo refresca todo', () => {
    client.setQueryData(
      ['myGroups', true],
      [{ id: 10, competitionId: 5, competitions: [{ id: 5 }, { id: 8 }] }],
    );
    renderHook(() => useWebSocket(client));
    send({ type: 'DATA_UPDATED', competitionIds: [8, 9] });
    act(() => vi.advanceTimersByTime(FLUSH_MS));

    expect(invalidated).toContainEqual(['leaderboard']);
    expect(invalidated).toContainEqual(['radar']);
  });

  it('DATA_UPDATED con competiciones lo refresca todo si aún no hay ligas cargadas o la liga abierta la juega', () => {
    const { unmount } = renderHook(() => useWebSocket(client));
    send({ type: 'DATA_UPDATED', competitionIds: [8] });
    act(() => vi.advanceTimersByTime(FLUSH_MS));
    expect(invalidated).toContainEqual(['leaderboard']);
    unmount();

    invalidated.length = 0;
    client.setQueryData(['myGroups', true], [{ id: 10, competitionId: 5 }]);
    client.setQueryData(['group', '77'], { id: 77, competitionId: 8 });
    renderHook(() => useWebSocket(client));
    send({ type: 'DATA_UPDATED', competitionIds: [8] });
    act(() => vi.advanceTimersByTime(FLUSH_MS));
    expect(invalidated).toContainEqual(['leaderboard']);
  });

  it('CLOCK_UPDATED de una competición que no sigo solo refresca sus partidos y su radar', () => {
    client.setQueryData(['myGroups', true], [{ id: 10, competitionId: 5 }]);
    renderHook(() => useWebSocket(client));
    send({ type: 'CLOCK_UPDATED', competitionIds: [8] });
    act(() => vi.advanceTimersByTime(FLUSH_MS));

    expect(invalidated).toEqual(
      expect.arrayContaining([
        ['matches', 8],
        ['radar', 8],
      ]),
    );
    expect(invalidated).toHaveLength(2);
  });

  it('LEAGUE_UPDATED invalida solo las consultas de esa liga', () => {
    client.setQueryData(['myGroups', true], [{ id: 10 }]);
    renderHook(() => useWebSocket(client));
    send({ type: 'LEAGUE_UPDATED', leagueId: 10 });
    act(() => vi.advanceTimersByTime(FLUSH_MS));

    expect(invalidated).toContainEqual(['leaderboard', '10']);
    expect(invalidated).toContainEqual(['groupMembers', '10']);
    // Lo que ve un miembro en Jornadas o en el cuadro: partidos, cierres y contador.
    expect(invalidated).toContainEqual(['matchdayFixtures', '10']);
    expect(invalidated).toContainEqual(['leaderboardMatchdays', '10']);
    expect(invalidated).toContainEqual(['customLockState', '10']);
    expect(invalidated).toContainEqual(['predictions', '10']);
    expect(invalidated).toContainEqual(['myPredictions']);
    expect(invalidated).toContainEqual(['myGroups']);
    // Nada global: ni otras ligas ni partidos, clasificaciones o cuadro oficial.
    expect(invalidated).not.toContainEqual(['leaderboard']);
    expect(invalidated).not.toContainEqual(['matches']);
    expect(invalidated).not.toContainEqual(['tournamentStandings']);
    expect(invalidated).not.toContainEqual(['tournamentOfficialBracket']);
  });

  it('muchos LEAGUE_UPDATED seguidos recargan la liga una vez cada diez segundos', () => {
    renderHook(() => useWebSocket(client));
    const reloads = () => invalidated.filter((key) => key[0] === 'leaderboard').length;
    send({ type: 'LEAGUE_UPDATED', leagueId: 10 });
    act(() => vi.advanceTimersByTime(FLUSH_MS));
    expect(reloads()).toBe(1);

    for (let i = 0; i < 20; i++) {
      send({ type: 'LEAGUE_UPDATED', leagueId: 10 });
      act(() => vi.advanceTimersByTime(2_000));
    }
    act(() => vi.advanceTimersByTime(LEAGUE_RELOAD_EVERY_MS));
    expect(reloads()).toBeLessThanOrEqual(6);
    // El último aviso también cuenta, y los resultados no esperan.
    const before = reloads();
    send({ type: 'LEAGUE_UPDATED', leagueId: 10 });
    send({ type: 'DATA_UPDATED' });
    act(() => vi.advanceTimersByTime(FLUSH_MS));
    expect(invalidated).toContainEqual(['matches']);
    act(() => vi.advanceTimersByTime(LEAGUE_RELOAD_EVERY_MS));
    expect(reloads()).toBeGreaterThan(before);
  });

  it('LEAGUE_UPDATED de una competición propia refresca también sus equipos y su tabla', () => {
    client.setQueryData(
      ['myGroups', true],
      [{ id: 10, competitionId: 99, customCompetition: true }],
    );
    renderHook(() => useWebSocket(client));
    send({ type: 'LEAGUE_UPDATED', leagueId: 10 });
    act(() => vi.advanceTimersByTime(FLUSH_MS));

    expect(invalidated).toContainEqual(['customTeams', '10']);
    expect(invalidated).toContainEqual(['competitionStandings', 99]);
  });

  it('LEAGUE_UPDATED de una liga ajena no recarga Mis ligas ni mis predicciones', () => {
    client.setQueryData(['myGroups', true], [{ id: 10 }]);
    renderHook(() => useWebSocket(client));
    send({ type: 'LEAGUE_UPDATED', leagueId: 99 });
    act(() => vi.advanceTimersByTime(FLUSH_MS));

    expect(invalidated).toContainEqual(['leaderboard', '99']);
    expect(invalidated).not.toContainEqual(['myGroups']);
    expect(invalidated).not.toContainEqual(['myPredictions']);
  });

  it('LEAGUE_REMOVED dice que ya no estás solo si es la liga que se mira, y repasa las ligas', () => {
    useAppStore.setState({ activeGroupId: '10' });
    client.setQueryData(['myGroups', true], [{ id: 10, name: 'Los del bar' }]);
    renderHook(() => useWebSocket(client));
    send({ type: 'LEAGUE_REMOVED', leagueId: 11 });
    expect(toast).not.toHaveBeenCalled();
    expect(invalidated).toEqual([['myGroups']]);

    send({ type: 'LEAGUE_REMOVED', leagueId: 10 });
    expect(toast).toHaveBeenCalledWith('Ya no estás en Los del bar', expect.anything());
    expect(invalidated).toEqual([['myGroups'], ['myGroups']]);
  });

  it('TRACKER_UPDATED recarga los marcadores al instante, sin el retraso aleatorio', () => {
    renderHook(() => useWebSocket(client));
    send({ type: 'TRACKER_UPDATED', trackerId: 7 });

    expect(invalidated).toEqual([['trackers']]);
  });

  it('POKER_UPDATED recarga al instante la liga de póker avisada (mesa, histórico y música) y nada más', () => {
    renderHook(() => useWebSocket(client));
    send({ type: 'POKER_UPDATED', leagueId: 7 });

    expect(invalidated).toEqual([['poker', '7']]);
  });

  it('POKER_UPDATED vuelve a pedir la liga, su histórico y su música si están en pantalla, y no los de otra liga', async () => {
    vi.restoreAllMocks();
    const fetches: string[] = [];
    const watch = (queryKey: readonly unknown[]) =>
      new QueryObserver(client, {
        queryKey,
        queryFn: () => {
          fetches.push(queryKey.join('/'));
          return queryKey.join('/');
        },
        staleTime: Infinity,
      }).subscribe(() => {});
    const stops = [
      watch(['poker', '7']),
      watch(['poker', '7', 'history']),
      watch(['poker', '7', 'music']),
      watch(['poker', '8']),
    ];
    await act(() => vi.advanceTimersByTimeAsync(0));
    fetches.length = 0;
    renderHook(() => useWebSocket(client));
    send({ type: 'POKER_UPDATED', leagueId: 7 });
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(fetches.sort()).toEqual(['poker/7', 'poker/7/history', 'poker/7/music']);
    stops.forEach((stop) => stop());
  });

  it('con el canal abierto el sondeo de las pantallas en directo es solo una reserva lenta; si se cae, vuelve a ser frecuente', () => {
    const interval = renderHook(() => useLivePollInterval());
    renderHook(() => useWebSocket(client));
    expect(interval.result.current).toBe(LIVE_OFFLINE_POLL_MS);

    const socket = FakeSocket.last!;
    act(() => socket.onopen!());
    expect(interval.result.current).toBe(LIVE_SAFETY_POLL_MS);

    act(() => socket.onclose!());
    expect(interval.result.current).toBe(LIVE_OFFLINE_POLL_MS);
  });

  it('CLOCK_UPDATED solo vuelve a pedir partidos y radar, y no al instante', () => {
    renderHook(() => useWebSocket(client));
    send({ type: 'CLOCK_UPDATED' });
    expect(invalidated).toHaveLength(0);
    act(() => vi.advanceTimersByTime(FLUSH_MS));

    expect(invalidated).toEqual(expect.arrayContaining([['matches'], ['radar']]));
    expect(invalidated).toHaveLength(2);
  });

  it('actualiza el marcador en la caché de partidos', () => {
    client.setQueryData(['matches', 2], [{ id: 1, homeScore: 0, awayScore: 0 }]);
    renderHook(() => useWebSocket(client));
    send({
      type: 'MATCH_SCORE_UPDATED',
      matchId: 1,
      homeScore: 2,
      awayScore: 1,
      status: 'FINISHED',
    });
    expect(client.getQueryData(['matches', 2])).toEqual([
      expect.objectContaining({ homeScore: 2, awayScore: 1, finished: true }),
    ]);
  });

  it('deduplicates mixed score/data events and cancels pending work on unmount', () => {
    const { unmount } = renderHook(() => useWebSocket(client));
    send({ type: 'MATCH_SCORE_UPDATED', matchId: 1 });
    send({ type: 'DATA_UPDATED' });
    act(() => vi.advanceTimersByTime(FLUSH_MS));
    expect(invalidated.filter((key) => key[0] === 'radar')).toHaveLength(1);
    expect(invalidated.filter((key) => key[0] === 'matches')).toHaveLength(1);
    const before = invalidated.length;
    send({ type: 'DATA_UPDATED' });
    const lateOpen = FakeSocket.last!.onopen!;
    const lateMessage = FakeSocket.last!.onmessage!;
    unmount();
    act(() => {
      lateOpen();
      lateMessage({ data: JSON.stringify({ type: 'LEAGUE_UPDATED', leagueId: 10 }) });
      vi.advanceTimersByTime(20000);
    });
    expect(invalidated).toHaveLength(before);
  });
});

describe('espera para reconectar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.spyOn(Math, 'random').mockReturnValue(1);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('crece con cada intento, con tope', () => {
    expect([0, 1, 2, 10].map(reconnectDelay)).toEqual([3_000, 6_000, 12_000, 60_000]);
    vi.mocked(Math.random).mockReturnValue(0);
    expect(reconnectDelay(10)).toBe(30_000);
  });

  it.each([
    ['al recuperar la red', () => window.dispatchEvent(new Event('online'))],
    ['al volver a primer plano', () => document.dispatchEvent(new Event('visibilitychange'))],
  ])('%s se conecta ya, sin acabar la espera', (_when, wake) => {
    const { unmount } = renderHook(() => useWebSocket(new QueryClient()));
    for (let i = 0; i < 6; i++) {
      act(() => FakeSocket.last!.onclose!());
      if (i < 5) act(() => vi.advanceTimersByTime(60_000));
    }
    const dead = FakeSocket.last;
    act(() => vi.advanceTimersByTime(10_000));
    expect(FakeSocket.last).toBe(dead);

    act(() => void wake());

    const next = FakeSocket.last;
    expect(next).not.toBe(dead);
    // Un solo intento: la espera anterior queda anulada.
    act(() => vi.advanceTimersByTime(60_000));
    expect(FakeSocket.last).toBe(next);
    unmount();
  });
});

describe('WebSocket recovery with active queries', () => {
  let client: QueryClient;
  const unsubscribe: (() => void)[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });
  afterEach(() => {
    unsubscribe.splice(0).forEach((stop) => stop());
    client.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reconciles stale active queries after reconnecting without receiving a new event', async () => {
    const queries = ['leaderboard', 'radar', 'groupMembers', 'matches'].map((key) => {
      const queryFn = vi.fn().mockResolvedValue(['fresh']);
      const observer = new QueryObserver(client, {
        queryKey: [key, '10'],
        queryFn,
        initialData: ['old'],
        staleTime: 0,
        refetchOnMount: false,
      });
      unsubscribe.push(observer.subscribe(() => {}));
      return queryFn;
    });
    const { unmount } = renderHook(() => useWebSocket(client));
    const old = FakeSocket.last!;
    act(() => old.onopen!());
    expect(queries.every((fn) => fn.mock.calls.length === 0)).toBe(true);
    act(() => old.onclose!());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(FakeSocket.last).not.toBe(old);
    await act(async () => FakeSocket.last!.onopen!());
    queries.forEach((fn) => expect(fn).toHaveBeenCalledTimes(1));
    await act(async () => FakeSocket.last!.onmessage!({ data: JSON.stringify({ type: 'PONG' }) }));
    queries.forEach((fn) => expect(fn).toHaveBeenCalledTimes(1));
    unmount();
    const last = FakeSocket.last;
    await vi.advanceTimersByTimeAsync(20000);
    expect(FakeSocket.last).toBe(last);
  });

  it('measures query work during a burst of 50 score events', async () => {
    let requests = 0;
    let cancellations = 0;
    for (const key of ['leaderboard', 'radar', 'matchdayStats']) {
      const observer = new QueryObserver(client, {
        queryKey: [key, '10'],
        initialData: [],
        staleTime: Infinity,
        queryFn: ({ signal }) => {
          requests++;
          signal.addEventListener('abort', () => cancellations++);
          return new Promise<string[]>(() => {});
        },
      });
      unsubscribe.push(observer.subscribe(() => {}));
    }
    const { unmount } = renderHook(() => useWebSocket(client));
    client.setQueryData(['matches', 2], [{ id: 1, homeScore: 0 }]);
    for (let i = 0; i < 50; i++)
      act(() =>
        FakeSocket.last!.onmessage!({
          data: JSON.stringify({
            type: 'MATCH_SCORE_UPDATED',
            matchId: 1,
            homeScore: i,
            awayScore: 0,
            status: 'IN_PLAY',
          }),
        }),
      );
    expect(client.getQueryData(['matches', 2])).toEqual([
      expect.objectContaining({ homeScore: 49 }),
    ]);
    expect(requests).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(FLUSH_MS));
    expect(requests).toBe(3);
    expect(cancellations).toBe(0);
    unmount();
  });
});
