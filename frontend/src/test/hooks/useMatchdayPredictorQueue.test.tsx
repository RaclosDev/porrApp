import { appState, type AppState } from '../context/leagueDataMock';
import {
  act,
  configure,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { MemoryRouter } from 'react-router-dom';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMatchdayPredictor } from '../../hooks/useMatchdayPredictor';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import { trackDraft } from '../../services/pendingDrafts';
import { queryClient } from '../../services/queryClient';
import { useAppStore } from '../../store/useAppStore';
import { noteServerDate, resetServerClockForTests } from '../../services/serverClock';
import type {
  Group,
  MatchdayFixture,
  MatchdayPoints,
  MatchdayPredictionInput,
  MatchdaySubmissionResult,
} from '../../types/api';

// Los toques seguidos se envían juntos, hasta 3 s después.
configure({ asyncUtilTimeout: 5000 });

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', () => ({
  fetchMatchdayFixtures: vi.fn(),
  fetchSurvivorStatus: vi.fn(),
  submitMatchdayPredictions: vi.fn(),
  fetchLeaderboardMatchdays: vi.fn(),
  fetchMe: vi.fn(),
  fetchGroup: vi.fn(),
}));
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() }),
}));

const DRAFT_KEY = 'draft_matchday_u7_g10';
const saved: MatchdaySubmissionResult = { success: true, saved: 1, message: 'ok' };

const match = (matchId: number, round: string, fields: Partial<MatchdayFixture> = {}) =>
  ({
    matchId,
    homeTeam: `Local ${matchId}`,
    awayTeam: `Visitante ${matchId}`,
    matchDate: '2099-11-14T20:00:00Z',
    round,
    groupName: null,
    finished: false,
    status: 'SCHEDULED',
    predHomeScore: null,
    predAwayScore: null,
    predSign: null,
    locked: false,
    lockReason: null,
    ...fields,
  }) as MatchdayFixture;

/** Servidor de mentira: guarda las predicciones y rechaza el envío entero si hay un partido cerrado. */
let server: MatchdayFixture[];
const change = (matchId: number, fields: Partial<MatchdayFixture>) => {
  server = server.map((f) => (f.matchId === matchId ? { ...f, ...fields } : f));
};
const signs = () =>
  Object.fromEntries(server.filter((f) => f.predSign).map((f) => [f.matchId, f.predSign]));
const save = (items: MatchdayPredictionInput[]) => {
  if (items.some((item) => server.find((f) => f.matchId === item.matchId)?.locked))
    throw new ApiError(409, 'La predicción está bloqueada.');
  items.forEach((item) => change(item.matchId, { predSign: item.sign }));
  return saved;
};
const stored = () => JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}');
const sentIds = () =>
  vi
    .mocked(api.submitMatchdayPredictions)
    .mock.calls.map(([, items]) => items.map((item) => item.matchId));

let context: Record<string, unknown>;
appState.mockImplementation(() => context as unknown as AppState);

const open = async (
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
  const hook = renderHook(() => useMatchdayPredictor(), { wrapper });
  await waitFor(() => expect(hook.result.current.roundFixtures.length).toBeGreaterThan(0));
  return hook;
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetServerClockForTests();
  context = {
    activeGroupId: '10',
    activeGroupIsLocked: false,
    activeGroupPoolFormat: 'MATCHDAY',
    leagueKind: 'matchday',
    userId: '7',
    userName: 'Ana',
    isAuthenticated: true,
  };
  server = [
    match(1, 'Jornada 13'),
    match(2, 'Jornada 13'),
    match(3, 'Jornada 14'),
    match(4, 'Jornada 14'),
  ];
  vi.mocked(api.fetchLeaderboardMatchdays).mockResolvedValue(
    ['Jornada 13', 'Jornada 14'].map(
      (label, index) => ({ label, current: index === 0, pointsByPrediction: {} }) as MatchdayPoints,
    ),
  );
  vi.mocked(api.fetchGroup).mockImplementation(
    async () => ({ poolFormat: context.activeGroupPoolFormat }) as Group,
  );
  vi.mocked(api.fetchMatchdayFixtures).mockImplementation(async (_group, round) =>
    server.filter((f) => !round || f.round === round),
  );
  vi.mocked(api.submitMatchdayPredictions).mockImplementation(async (_group, items) => save(items));
});

afterEach(() => {
  vi.useRealTimers();
  onlineManager.setOnline(true);
});

describe('superviviente sin red', () => {
  it('el equipo elegido en otra jornada sale como usado, aunque solo esté en el borrador', async () => {
    context = { ...context, activeGroupPoolFormat: 'SURVIVOR' };
    server = server.map((f) => ({ ...f, homeTeamId: f.matchId * 10, awayTeamId: 99 }));
    vi.mocked(api.fetchSurvivorStatus).mockResolvedValue({
      eliminated: false,
      survived: 0,
      eliminatedRound: null,
      missed: false,
      picks: [],
    });
    const { result } = await open();
    act(() => result.current.setSelectedRound('Jornada 14'));
    await waitFor(() => expect(result.current.roundFixtures[0]?.matchId).toBe(3));
    act(() => result.current.setSelectedRound('Jornada 13'));
    await waitFor(() => expect(result.current.roundFixtures[0]?.matchId).toBe(1));

    act(() => onlineManager.setOnline(false));
    act(() => result.current.handleSurvivorPick(1, '2'));
    expect(result.current.usedTeams.size).toBe(0);
    act(() => result.current.setSelectedRound('Jornada 14'));

    await waitFor(() => expect([...result.current.usedTeams]).toEqual([[99, 'Jornada 13']]));
    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();
  });
});

describe('cola de predicciones: toda la liga', () => {
  it('lo elegido antes de cambiar de jornada se envía aunque el primer guardado tarde', async () => {
    let finish = () => {};
    vi.mocked(api.submitMatchdayPredictions).mockImplementationOnce(
      (_group, items) => new Promise((resolve) => (finish = () => resolve(save(items)))),
    );
    const { result } = await open();
    act(() => result.current.handleQuickSign(1, '1'));
    await waitFor(() => expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(1));
    act(() => result.current.handleQuickSign(2, 'X'));
    act(() => result.current.setSelectedRound('Jornada 14'));
    await waitFor(() => expect(result.current.roundFixtures.map((f) => f.matchId)).toEqual([3, 4]));
    expect(result.current.unsent).toBe(2);

    await act(async () => finish());

    await waitFor(() => expect(signs()).toEqual({ 1: '1', 2: 'X' }));
    await waitFor(() => expect(result.current.unsent).toBe(0));
    expect(stored()).toEqual({});
  });

  it('«Reintentar» envía lo que falló aunque se mire otra jornada', async () => {
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValueOnce(new ApiError(503, 'caído'));
    const { result } = await open();
    act(() => result.current.handleQuickSign(1, '2'));
    await waitFor(() => expect(result.current.saveStatus).toBe('error'));
    act(() => result.current.setSelectedRound('Jornada 14'));
    await waitFor(() => expect(result.current.activeRound).toBe('Jornada 14'));

    act(() => result.current.retrySave());

    await waitFor(() => expect(signs()).toEqual({ 1: '2' }));
    await waitFor(() => expect(result.current.saveStatus).not.toBe('error'));
  });

  it('superviviente: cada jornada manda una sola elección', async () => {
    context.activeGroupPoolFormat = 'SURVIVOR';
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ 3: { homeScore: '', awayScore: '', sign: '1' } }),
    );
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValueOnce(new ApiError(503, 'caído'));
    const { result } = await open();
    await waitFor(() => expect(result.current.saveStatus).toBe('error'));

    act(() => result.current.handleSurvivorPick(1, '1'));
    act(() => result.current.handleSurvivorPick(2, '2'));

    await waitFor(() => expect(stored()).toEqual({}));
    vi.mocked(api.submitMatchdayPredictions).mock.calls.forEach(([, items]) =>
      expect(items.filter((item) => item.matchId <= 2).length).toBeLessThanOrEqual(1),
    );
    expect(signs()).toMatchObject({ 2: '2', 3: '1' });
  });

  it('superviviente: la elección de otra pestaña se sustituye y se puede devolver', async () => {
    context.activeGroupPoolFormat = 'SURVIVOR';
    const { result } = await open();
    await waitFor(() => expect(result.current.settled).toBe(true));
    act(() => onlineManager.setOnline(false));
    const other = { homeScore: '', awayScore: '', sign: '1' };
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ 1: other, 3: other }));

    act(() => result.current.handleSurvivorPick(2, '2'));
    expect(stored()).toMatchObject({ 1: { sign: '' }, 2: { sign: '2' }, 3: { sign: '1' } });

    const aviso = vi.mocked(toast.success).mock.calls[0][0] as (shown: object) => ReactElement;
    render(aviso({ id: 'x' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Deshacer' })));
    expect(stored()).toMatchObject({ 1: { sign: '1' }, 2: { sign: '' }, 3: { sign: '1' } });
  });

  it('superviviente: un borrador con dos equipos en la jornada se arregla y se envía', async () => {
    context.activeGroupPoolFormat = 'SURVIVOR';
    const pick = { homeScore: '', awayScore: '', sign: '1' };
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ 1: pick, 2: pick, 3: pick, 4: pick }));

    const { result } = await open();

    await waitFor(() => expect(signs()).toEqual({ 2: '1', 4: '1' }));
    expect(sentIds()).toEqual([[2, 4]]);
    await waitFor(() => expect(stored()).toEqual({}));
    expect(result.current.predictionFor(1).sign).toBe('');
    expect(result.current.discardedNotice).toBeNull();
  });

  it('superviviente: el error de guardado quita el aviso de deshacer', async () => {
    context.activeGroupPoolFormat = 'SURVIVOR';
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValue(new ApiError(500, 'caído'));
    const { result } = await open();
    act(() => result.current.handleSurvivorPick(1, '1'));
    act(() => result.current.handleSurvivorPick(2, '2'));
    await waitFor(() => expect(result.current.saveStatus).toBe('error'));
    expect(vi.mocked(toast.success).mock.calls[0][1]).toMatchObject({ id: 'survivor-undo' });
    expect(toast.dismiss).toHaveBeenCalledWith('survivor-undo');
  });
});

describe('superviviente: volver al equipo de antes', () => {
  /** El servidor deja un equipo por jornada y apunta cuándo se eligió. */
  const pickOne = (items: MatchdayPredictionInput[]) => {
    items.forEach((item) => {
      const round = server.find((f) => f.matchId === item.matchId)?.round;
      server = server.map((f) =>
        f.round === round ? { ...f, predSign: null, predChosenAt: null } : f,
      );
      change(item.matchId, { predSign: item.sign, predChosenAt: Date.now() });
    });
    return saved;
  };
  const undo = async () => {
    const aviso = vi.mocked(toast.success).mock.calls.at(-1)![0] as (shown: object) => ReactElement;
    render(aviso({ id: 'x' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Deshacer' })));
  };
  const agree = async (hook: Awaited<ReturnType<typeof open>>, matchId: number) => {
    await waitFor(() => expect(signs()).toEqual({ [matchId]: '1' }));
    await waitFor(() => expect(stored()).toEqual({}));
    expect(hook.result.current.predictionFor(matchId).sign).toBe('1');
    expect(hook.result.current.predictionFor(matchId === 1 ? 2 : 1).sign).toBe('');
    expect(toast).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    context.activeGroupPoolFormat = 'SURVIVOR';
    // La hora del servidor llega en segundos enteros: hasta 1 s por detrás.
    noteServerDate(new Date(Date.now() - 1000).toUTCString());
    change(1, { predSign: '1', predChosenAt: Date.now() - 60_000 });
    vi.mocked(api.submitMatchdayPredictions).mockImplementation(async (_group, items) =>
      pickOne(items),
    );
  });

  it('mientras se guarda el otro', async () => {
    let answer = () => {};
    vi.mocked(api.submitMatchdayPredictions).mockImplementationOnce(
      (_group, items) => new Promise((resolve) => (answer = () => resolve(pickOne(items)))),
    );
    const hook = await open();
    await waitFor(() => expect(hook.result.current.settled).toBe(true));
    act(() => hook.result.current.handleSurvivorPick(2, '1'));
    await waitFor(() => expect(api.submitMatchdayPredictions).toHaveBeenCalled());
    act(() => hook.result.current.handleSurvivorPick(1, '1'));
    await act(async () => answer());
    await agree(hook, 1);
  });

  it.each(['tocándolo', 'con «Deshacer»'])('recién guardado el otro, %s', async (how) => {
    const hook = await open();
    await waitFor(() => expect(hook.result.current.settled).toBe(true));
    // Los partidos tardan en volver a llegar.
    let arrive = () => {};
    vi.mocked(api.fetchMatchdayFixtures).mockImplementationOnce(
      (_group, round) =>
        new Promise((resolve) => (arrive = () => resolve(server.filter((f) => f.round === round)))),
    );
    act(() => hook.result.current.handleSurvivorPick(2, '1'));
    await waitFor(() => expect(signs()).toEqual({ 2: '1' }));
    await waitFor(() => expect(stored()).toEqual({}));
    if (how === 'tocándolo') act(() => hook.result.current.handleSurvivorPick(1, '1'));
    else await undo();
    await act(async () => arrive());
    await agree(hook, 1);
  });

  describe('tras salir de la pantalla con el cambio sin enviar', () => {
    let answer = () => {};
    /** Cambia al 2 y sale: lo envía `pendingDrafts`, y el servidor aún no ha contestado. */
    const leave = async () => {
      queryClient.clear();
      useAppStore.setState({ userId: '7', isAuthenticated: true, isDemoMode: false });
      vi.mocked(api.fetchMe).mockResolvedValue({ userId: 7 } as never);
      vi.mocked(api.submitMatchdayPredictions).mockImplementationOnce(
        (_group, items) => new Promise((resolve) => (answer = () => resolve(pickOne(items)))),
      );
      const hook = await open(queryClient);
      await waitFor(() => expect(hook.result.current.settled).toBe(true));
      act(() => hook.result.current.handleSurvivorPick(2, '1'));
      hook.unmount();
      await waitFor(() => expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(1));
    };
    afterEach(() => {
      useAppStore.setState({ isAuthenticated: false });
      queryClient.clear();
    });

    it('al volver solo sale el nuevo, y tocar el de antes se guarda', async () => {
      await leave();
      await act(async () => answer());
      await waitFor(() => expect(stored()).toEqual({}));
      // Al volver, los partidos tardan en llegar: se ve lo último pedido.
      let arrive = () => {};
      vi.mocked(api.fetchMatchdayFixtures).mockImplementationOnce(
        (_group, round) =>
          new Promise(
            (resolve) => (arrive = () => resolve(server.filter((f) => f.round === round))),
          ),
      );
      const hook = await open(queryClient);
      expect(hook.result.current.predictionFor(1).sign).toBe('');
      expect(hook.result.current.predictionFor(2).sign).toBe('1');
      act(() => hook.result.current.handleSurvivorPick(1, '1'));
      await act(async () => arrive());
      await agree(hook, 1);
    });

    it('«Deshacer» desde otra pantalla mientras se envía no se queda sin enviar', async () => {
      await leave();
      await undo();
      // El envío tarda más que la pausa de los toques.
      await act(() => new Promise((resolve) => setTimeout(resolve, 900)));
      await act(async () => answer());
      await waitFor(() => expect(signs()).toEqual({ 1: '1' }));
      await waitFor(() => expect(stored()).toEqual({}));
    });
  });

  it('un hueco que quedó en el borrador no tapa lo guardado', async () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ 1: { homeScore: '', awayScore: '', sign: '', known: ['||1||'] } }),
    );
    const { result } = await open();
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.predictionFor(1).sign).toBe('1');
  });
});

describe('superviviente: elecciones que el servidor ya no admite', () => {
  const pick = { homeScore: '', awayScore: '', sign: '1' };
  const alive = { eliminated: false, survived: 0, eliminatedRound: null, missed: false, picks: [] };
  /** Como el servidor: rechaza el envío entero por una sola elección que no valga. */
  const strict = (items: MatchdayPredictionInput[]) => {
    for (const { matchId, sign } of items) {
      const own = server.find((f) => f.matchId === matchId)!;
      const teamOf = (f: MatchdayFixture, s: string | null) =>
        s === '1' ? f.homeTeamId : s === '2' ? f.awayTeamId : null;
      for (const f of server) {
        if (f.matchId === matchId || !f.predSign) continue;
        if (f.round === own.round && f.locked) throw new ApiError(409, 'ya está cerrada');
        if (f.round !== own.round && teamOf(f, f.predSign) === teamOf(own, sign))
          throw new ApiError(409, 'Ya elegiste ese equipo');
      }
    }
    return save(items);
  };
  beforeEach(() => {
    context.activeGroupPoolFormat = 'SURVIVOR';
    server = server.map((f) => ({ ...f, homeTeamId: f.matchId * 10, awayTeamId: 99 }));
    vi.mocked(api.fetchSurvivorStatus).mockResolvedValue(alive);
    vi.mocked(api.submitMatchdayPredictions).mockImplementation(async (_id, items) =>
      strict(items),
    );
  });

  it.each(['LIVE', 'CANCELLED'])(
    'con tu partido %s no se puede elegir otro, y uno atascado se descarta y sale el resto',
    async (status) => {
      change(1, { predSign: '1', locked: true, status });
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ 2: pick, 3: pick }));

      const { result } = await open();

      expect(result.current.survivorPickClosed).toBe(true);
      await waitFor(() => expect(signs()).toEqual({ 1: '1', 3: '1' }));
      await waitFor(() => expect(stored()).toEqual({}));
      expect(result.current.predictionFor(2).sign).toBe('');
      expect(result.current.saveStatus).not.toBe('error');
      expect(toast.error).toHaveBeenCalledWith(
        'Local 2 no se guardó: tu elección de Jornada 13 ya estaba cerrada.',
      );
      act(() => result.current.setSelectedRound('Jornada 14'));
      await waitFor(() => expect(result.current.survivorPickClosed).toBe(false));
    },
  );

  it('un equipo usado desde otro móvil se descarta con su motivo y sale el resto', async () => {
    server.push(match(5, 'Jornada 15', { homeTeamId: 20, awayTeamId: 98 }));
    const { result } = await open();
    change(5, { predSign: '1' });
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ 3: pick }));
    act(() => result.current.handleSurvivorPick(2, '1'));

    await waitFor(() => expect(signs()).toEqual({ 3: '1', 5: '1' }));
    await waitFor(() => expect(stored()).toEqual({}));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('Local 2 no se guardó: ya lo elegiste en Jornada 15.');
    // La elección anterior ya ha vuelto: su aviso de deshacer se quita.
    expect(toast.dismiss).toHaveBeenCalledWith('survivor-undo');
  });

  it('eliminado desde otro sitio: se dice y no se queda atascado', async () => {
    const { result } = await open();
    vi.mocked(api.fetchSurvivorStatus).mockResolvedValue({ ...alive, eliminated: true });
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValue(new ApiError(409, 'eliminado'));
    act(() => result.current.handleSurvivorPick(2, '1'));

    await waitFor(() => expect(stored()).toEqual({}));
    expect(toast.error).toHaveBeenCalledWith('Local 2 no se guardó: ya estás eliminado.');
    await waitFor(() => expect(result.current.survivor?.eliminated).toBe(true));
  });

  it('si no se sabe por qué lo rechaza, la elección se conserva y se enseña el error', async () => {
    const { result } = await open();
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValue(new ApiError(409, 'otro motivo'));
    act(() => result.current.handleSurvivorPick(2, '1'));

    await waitFor(() => expect(result.current.saveErrorMsg).toBe('otro motivo'));
    expect(stored()).toMatchObject({ 2: { sign: '1' } });
  });
});

describe('cola de predicciones: partidos cerrados', () => {
  it('un partido recién cerrado se descarta con aviso y los demás se guardan', async () => {
    const { result } = await open();
    change(1, { locked: true });
    let finish = () => {};
    vi.mocked(api.submitMatchdayPredictions).mockImplementationOnce(
      (_group, items) =>
        new Promise((resolve, reject) => {
          finish = () => {
            try {
              resolve(save(items));
            } catch (error) {
              reject(error);
            }
          };
        }),
    );
    act(() => result.current.handleQuickSign(1, '1'));
    act(() => result.current.handleQuickSign(2, 'X'));
    await waitFor(() => expect(api.submitMatchdayPredictions).toHaveBeenCalled());
    await act(async () => finish());

    await waitFor(() => expect(signs()).toEqual({ 2: 'X' }));
    await waitFor(() => expect(result.current.saveStatus).not.toBe('saving'));
    expect(result.current.discardedNotice).toMatch(/^Una predicción no se guardó/);
    expect(result.current.saveErrorMsg).toBe('');
    expect(result.current.predictionFor(1).sign).toBe('');
    expect(stored()).toEqual({});

    act(() => result.current.dismissDiscarded());
    expect(result.current.discardedNotice).toBeNull();
  });

  it('también si el cerrado es de una jornada que no se está mirando', async () => {
    change(3, { locked: true });
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        2: { homeScore: '', awayScore: '', sign: '1' },
        3: { homeScore: '', awayScore: '', sign: '1' },
      }),
    );

    const { result } = await open();

    await waitFor(() => expect(signs()).toEqual({ 2: '1' }));
    // Se miran todos los partidos antes de enviar: el cerrado ni sale.
    expect(sentIds()).toEqual([[2]]);
    await waitFor(() => expect(result.current.discardedNotice).not.toBeNull());
  });

  it('si han quitado el partido de la liga, se dice eso y no que estaba cerrado', async () => {
    const { result } = await open();
    server = server.filter((f) => f.matchId !== 1);
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValueOnce(
      new ApiError(400, 'Partido no válido para esta liga'),
    );
    act(() => result.current.handleQuickSign(1, '1'));

    await waitFor(() =>
      expect(result.current.discardedNotice).toBe(
        'Una predicción no se guardó: ese partido ya no está en la liga.',
      ),
    );
    expect(stored()).toEqual({});
    await waitFor(() => expect(result.current.roundFixtures.map((f) => f.matchId)).toEqual([2]));
  });

  it('un rechazo que no es por un partido cerrado se enseña, sin repetir el envío sin fin', async () => {
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValue(
      new ApiError(409, 'Ya estás eliminado'),
    );
    const { result } = await open();
    act(() => result.current.handleQuickSign(1, '1'));

    await waitFor(() => expect(result.current.saveErrorMsg).toBe('Ya estás eliminado'));
    await act(async () => {});
    expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(1);
    expect(result.current.discardedNotice).toBeNull();
  });

  it('superviviente: si el cambio llega tarde sigue la elección anterior', async () => {
    context.activeGroupPoolFormat = 'SURVIVOR';
    change(1, { predSign: '1' });
    const { result } = await open();
    await waitFor(() => expect(result.current.predictionFor(1).sign).toBe('1'));
    change(2, { locked: true });

    act(() => result.current.handleSurvivorPick(2, '2'));

    await waitFor(() => expect(result.current.discardedNotice).not.toBeNull());
    expect(result.current.predictionFor(1).sign).toBe('1');
    expect(signs()).toEqual({ 1: '1' });
    expect(toast.dismiss).toHaveBeenCalledWith('survivor-undo');
  });

  it('fuera de la pantalla, lo descartado se dice con un aviso flotante', async () => {
    const { result, unmount } = await open();
    change(1, { locked: true });
    let refuse = () => {};
    vi.mocked(api.submitMatchdayPredictions).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          refuse = () => reject(new ApiError(409, 'La predicción está bloqueada.'));
        }),
    );
    act(() => result.current.handleQuickSign(1, '1'));
    await waitFor(() => expect(api.submitMatchdayPredictions).toHaveBeenCalled());
    unmount();
    refuse();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Una predicción no se guardó: el partido ya estaba cerrado.',
      ),
    );
  });

  it('al llegar la hora de cierre del servidor la tarjeta se cierra sola', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // El móvil va una hora atrasado respecto al servidor.
    const serverTime = Date.now() + 3_600_000;
    noteServerDate(new Date(serverTime).toUTCString());
    change(1, { lockAt: new Date(serverTime + 60_000).toISOString() });
    const { result } = await open();
    expect(result.current.fixtures[0].locked).toBe(false);
    act(() => result.current.setSelectedMatchForFriends(result.current.fixtures[0]));

    await act(() => vi.advanceTimersByTimeAsync(62_000));

    expect(result.current.fixtures[0].locked).toBe(true);
    // También el de la hoja de predicciones que estaba abierta.
    expect(result.current.selectedMatchForFriends?.locked).toBe(true);
    expect(result.current.fixtures[1].locked).toBe(false);
  });

  it('sin saber la hora del servidor no se cierra nada antes de tiempo', async () => {
    change(1, { lockAt: '2020-01-01T00:00:00Z' });
    const { result } = await open();
    expect(result.current.fixtures[0].locked).toBe(false);
  });
});

describe('cola de predicciones: toques seguidos', () => {
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const openTimed = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    return open();
  };

  it('cada toque se envía al momento, también los seguidos', async () => {
    const { result } = await openTimed();
    act(() => result.current.handleQuickSign(1, '1'));
    await pass(20);
    expect(signs()).toEqual({ 1: '1' });
    expect(result.current.pending(1)).toBe(false);
    act(() => result.current.handleQuickSign(1, 'X'));
    await pass(20);
    expect(signs()).toEqual({ 1: 'X' });
    act(() => result.current.handleQuickSign(2, '2'));
    await pass(20);
    expect(signs()).toEqual({ 1: 'X', 2: '2' });
    expect(result.current.unsent).toBe(0);
  });

  it('el marcador se envía una vez al parar de tocar, no gol a gol', async () => {
    const { result } = await openTimed();
    const score = (homeScore: string) => ({ homeScore, awayScore: '0', sign: '1' }) as const;
    act(() => result.current.handleScorePick(1, score('1')));
    await pass(150);
    act(() => result.current.handleScorePick(1, score('2')));
    await pass(150);
    expect(sentIds()).toEqual([]);
    await pass(200);
    expect(sentIds()).toEqual([[1]]);
  });

  it('90 toques en 45 s no agotan el límite y recargan una sola vez al parar', async () => {
    server = Array.from({ length: 90 }, (_, i) => match(i + 1, 'Jornada 13'));
    const { result } = await openTimed();
    vi.mocked(api.fetchMatchdayFixtures).mockClear();

    for (const { matchId } of [...server]) {
      act(() => result.current.handleQuickSign(matchId, '1'));
      expect(result.current.predictionFor(matchId).sign).toBe('1');
      await pass(500);
    }
    expect(api.fetchMatchdayFixtures).not.toHaveBeenCalled();
    await pass(8_000);

    expect(Object.keys(signs())).toHaveLength(90);
    expect(result.current.unsent).toBe(0);
    expect(sentIds().length).toBeLessThanOrEqual(75);
    expect(api.fetchMatchdayFixtures).toHaveBeenCalledTimes(1);
  });

  it('un partido que se cierra durante la pausa se envía ya', async () => {
    const serverTime = Date.now();
    noteServerDate(new Date(serverTime).toUTCString());
    change(1, { lockAt: new Date(serverTime + 8_000).toISOString() });
    change(2, { lockAt: new Date(serverTime + 3_600_000).toISOString() });
    const { result } = await openTimed();

    const score = { homeScore: '1', awayScore: '0', sign: '1' } as const;
    act(() => result.current.handleScorePick(2, score));
    await pass(50);
    expect(sentIds()).toEqual([]);
    act(() => result.current.handleScorePick(1, score));
    await pass(50);
    expect(sentIds()).toEqual([[1, 2]]);
  });

  it('al ocultar la app sale lo que esperaba', async () => {
    const { result } = await openTimed();
    act(() => result.current.handleQuickSign(1, '1'));
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    hidden.mockRestore();
    await pass(50);
    expect(signs()).toEqual({ 1: '1' });
    await pass(1_000);
    expect(sentIds()).toHaveLength(1);
  });

  it('al salir de la pantalla durante la pausa se envía sin esperar', async () => {
    useAppStore.setState({ userId: '7', isAuthenticated: true, isDemoMode: false });
    vi.mocked(api.fetchMe).mockResolvedValue({ userId: 7 } as never);
    const { result, unmount } = await openTimed();
    act(() => result.current.handleQuickSign(1, '1'));
    unmount();
    await pass(100);
    expect(signs()).toEqual({ 1: '1' });
    expect(stored()).toEqual({});
    await pass(5_000);
    expect(sentIds()).toHaveLength(1);
    useAppStore.setState({ isAuthenticated: false });
  });

  it('con «demasiadas peticiones» se vuelve a probar solo, sin aviso de error', async () => {
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValueOnce(new ApiError(429, 'espera'));
    const { result } = await openTimed();
    act(() => result.current.handleQuickSign(1, '1'));
    await pass(3_000);
    expect(sentIds()).toHaveLength(1);
    expect(result.current.saveStatus).toBe('idle');
    expect(result.current.saveErrorMsg).toBe('');
    expect(result.current.notSent(1)).toBe(true);
    // Un toque más no insiste antes de tiempo.
    act(() => result.current.handleQuickSign(2, '1'));
    await pass(5_000);
    expect(sentIds()).toHaveLength(1);
    await pass(20_000);
    expect(signs()).toEqual({ 1: '1', 2: '1' });
    expect(result.current.unsent).toBe(0);
  });

  it('superviviente de la NFL: el aviso de cambio habla de semanas', async () => {
    context = {
      ...context,
      activeGroupPoolFormat: 'SURVIVOR',
      activeCompetitionExternalId: 'nfl',
    };
    const { result } = await openTimed();
    act(() => result.current.handleSurvivorPick(1, '1'));
    act(() => result.current.handleSurvivorPick(2, '2'));
    const notice = vi.mocked(toast.success).mock.calls[0][0] as (shown: object) => ReactElement;
    render(notice({ id: 'x' }));
    expect(screen.getByText(/Solo vale una elección por semana/)).toBeInTheDocument();
    await pass(1_000);
    expect(signs()).toMatchObject({ 2: '2' });
    expect(sentIds().at(-1)).toContain(2);
  });
});

describe('cola de predicciones: red', () => {
  it('si se pierde la respuesta pero ya estaba guardado, el aviso se quita solo', async () => {
    vi.mocked(api.submitMatchdayPredictions).mockImplementationOnce(async (_group, items) => {
      save(items);
      throw new ApiError(0, 'No se ha podido conectar');
    });
    const { result } = await open();
    act(() => result.current.handleQuickSign(1, '1'));

    await waitFor(() => expect(signs()).toEqual({ 1: '1' }));
    await waitFor(() => expect(result.current.unsent).toBe(0));
    expect(result.current.saveStatus).toBe('idle');
    expect(result.current.saveErrorMsg).toBe('');
    expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(1);
  });

  it('al volver la red se envía lo pendiente sin tocar nada', async () => {
    const { result } = await open();
    act(() => onlineManager.setOnline(false));
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValueOnce(new ApiError(0, 'sin red'));
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ 3: { homeScore: '', awayScore: '', sign: '2' } }),
    );
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.saveStatus).toBe('error'));
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(signs()).toEqual({ 3: '2' }));
  });

  it('sin red lo elegido sale «Sin enviar» al momento, sin intentarlo, y se envía al volver', async () => {
    const { result } = await open();
    act(() => onlineManager.setOnline(false));
    act(() => result.current.handleQuickSign(1, '1'));

    expect(result.current.predictionFor(1).sign).toBe('1');
    expect(result.current.pending(1)).toBe(true);
    expect(result.current.notSent(1)).toBe(true);
    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(signs()).toEqual({ 1: '1' }));
    await waitFor(() => expect(result.current.pending(1)).toBe(false));
    expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(1);
  });

  it('al volver la red con la pantalla abierta no pisa lo que se cambió después en otro dispositivo', async () => {
    change(1, { predSign: '1' });
    const { result } = await open();
    act(() => onlineManager.setOnline(false));
    act(() => result.current.handleQuickSign(1, 'X'));
    act(() => result.current.handleQuickSign(3, '1'));
    change(1, { predSign: '2' });

    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(signs()).toEqual({ 1: '2', 3: '1' }));
    await waitFor(() => expect(result.current.predictionFor(1).sign).toBe('2'));
    expect(sentIds()).toEqual([[3]]);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('otro dispositivo'), {
      id: 'overridden',
    });
  });

  it('si se corta justo tras guardar, lo siguiente que se elige no se toma por un cambio ajeno', async () => {
    const { result } = await open();
    // Guardado, pero sin red los partidos ya no se vuelven a pedir.
    vi.mocked(api.submitMatchdayPredictions).mockImplementationOnce(async (_group, items) => {
      save(items);
      onlineManager.setOnline(false);
      return saved;
    });
    act(() => result.current.handleQuickSign(1, 'X'));
    await waitFor(() => expect(result.current.pending(1)).toBe(false));
    act(() => result.current.handleQuickSign(1, '2'));
    expect(stored()[1].known).toEqual(['||X||']);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(signs()).toEqual({ 1: '2' }));
  });

  it('si al abrir la app ya se estaba enviando, la pantalla no lo manda otra vez', async () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ 1: { homeScore: '', awayScore: '', sign: '1' } }),
    );
    let finish = () => {};
    const flight = trackDraft(
      DRAFT_KEY,
      new Promise<void>((resolve) => {
        finish = () => {
          change(1, { predSign: '1' });
          localStorage.removeItem(DRAFT_KEY);
          resolve();
        };
      }),
    );
    const { result } = await open();
    expect(result.current.pending(1)).toBe(true);

    await act(async () => {
      finish();
      await flight;
    });

    await waitFor(() => expect(result.current.pending(1)).toBe(false));
    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();
  });
});

it('al recargar justo tras elegir, la jornada a la que pasa sola se ve con lo guardado', async () => {
  // La 12 es la actual y ya no admite nada; la 13 está entera en el servidor, también lo del borrador.
  server = [
    match(9, 'Jornada 12', { locked: true }),
    match(1, 'Jornada 13', { predSign: '1' }),
    match(2, 'Jornada 13', { predSign: 'X' }),
  ];
  vi.mocked(api.fetchLeaderboardMatchdays).mockResolvedValue(
    ['Jornada 12', 'Jornada 13'].map(
      (label, index) => ({ label, current: index === 0, pointsByPrediction: {} }) as MatchdayPoints,
    ),
  );
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify({ 1: { homeScore: '', awayScore: '', sign: '1' } }),
  );
  // Lo que se pide para enviar lo pendiente contesta cuando ya se está viendo la 13.
  let answer = () => {};
  const late = new Promise<void>((resolve) => (answer = resolve));
  vi.mocked(api.fetchMatchdayFixtures).mockImplementation(async (_group, round) => {
    if (!round) await late;
    return server.filter((f) => !round || f.round === round);
  });
  const { result } = await open();
  await waitFor(() => expect(result.current.activeRound).toBe('Jornada 13'));
  await waitFor(() => expect(result.current.predictionFor(2).sign).toBe('X'));

  await act(async () => answer());
  await waitFor(() => expect(result.current.unsent).toBe(0));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  expect(result.current.activeRound).toBe('Jornada 13');
  expect(result.current.predictionFor(1).sign).toBe('1');
  expect(result.current.predictionFor(2).sign).toBe('X');
  expect(result.current.counts.pending).toBe(0);
});
