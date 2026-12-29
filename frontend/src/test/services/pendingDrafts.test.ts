import { onlineManager, QueryObserver } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import {
  baseOf,
  draftInFlight,
  knownSavedAt,
  ownDraft,
  resendBracket,
  savedElsewhere,
  sendPendingDrafts,
  submitBracket,
  trackDraft,
} from '../../services/pendingDrafts';
import { myPredictionsQuery } from '../../services/queries';
import { queryClient } from '../../services/queryClient';
import { queryKeys } from '../../services/queryKeys';
import { noteServerDate, resetServerClockForTests } from '../../services/serverClock';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../services/api');
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() }),
}));

const sign = (value: string) => ({ homeScore: '', awayScore: '', sign: value });
const fixture = (matchId: number, fields = {}) =>
  ({
    matchId,
    round: 'Jornada 1',
    homeTeam: 'A',
    awayTeam: 'B',
    locked: false,
    ...fields,
  }) as never;
const put = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
const get = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');

const lockState = (lockedPicks = [[false, false]]) =>
  ({
    lockedPicks,
    lockedGroups: [],
    fullyLocked: false,
    knockoutRounds: [
      {
        round: 'r16',
        drawn: true,
        expectedTies: 2,
        ties: [
          { home: 'Rayo', away: 'Betis', winner: null, matchIds: [1] },
          { home: 'Athletic', away: 'Dépor', winner: null, matchIds: [2] },
        ],
      },
    ],
  }) as never;
const cup = (picks: (string | null)[], base: (string | null)[][] = [], sent?: string[]) => ({
  base: JSON.stringify([base, []]),
  sent,
  picks: [picks],
  games: [[null, null]],
  data: { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [picks] },
});
const saved = (customRounds: (string | null)[][]) =>
  vi
    .mocked(api.fetchMyPredictions)
    .mockResolvedValue([{ key: '9', groupId: 7, data: { customRounds } }] as never);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  queryClient.clear();
  onlineManager.setOnline(true);
  useAppStore.setState({ userId: '2', userName: 'Ana', isAuthenticated: true, isDemoMode: false });
  vi.mocked(api.fetchMe).mockResolvedValue({ userId: 2 } as never);
  vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
  vi.mocked(api.fetchMyGroups).mockResolvedValue([]);
  vi.mocked(api.fetchSurvivorStatus).mockResolvedValue({ eliminated: false } as never);
  vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'MATCH_DAY' } as never);
  vi.mocked(api.createPrediction).mockResolvedValue({} as never);
  vi.mocked(api.submitMatchdayPredictions).mockResolvedValue({} as never);
  vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState());
});
afterEach(() => useAppStore.setState({ isAuthenticated: false }));

describe('envío de lo pendiente al abrir la app', () => {
  it('envía las jornadas de todas las ligas de la cuenta, y nada de otra cuenta', async () => {
    put('draft_matchday_u2_g60', { 1: sign('1') });
    put('draft_matchday_u2_g61', { 1: sign('X') });
    put('draft_matchday_u3_g60', { 1: sign('2') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);

    await sendPendingDrafts();

    expect(vi.mocked(api.submitMatchdayPredictions).mock.calls.map(([id]) => id)).toEqual([
      '60',
      '61',
    ]);
    expect(get('draft_matchday_u2_g60')).toBeNull();
    expect(get('draft_matchday_u3_g60')).toEqual({ 1: sign('2') });
  });

  it.each([
    ['el servidor dice que la sesión es de otra persona', () => 3],
    [
      'la cuenta cambia mientras se prepara el envío',
      () => {
        useAppStore.setState({ userId: '3' });
        return 2;
      },
    ],
  ])('no envía si %s', async (_, userId) => {
    put('draft_matchday_u2_g60', { 1: sign('1') });
    vi.mocked(api.fetchMe).mockImplementation(async () => ({ userId: userId() }) as never);
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);

    await sendPendingDrafts();

    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();
    expect(get('draft_matchday_u2_g60')).not.toBeNull();
  });

  it('no envía lo de la pantalla abierta; al cerrarla, sí y una sola vez', async () => {
    put('draft_matchday_u2_g60', { 1: sign('1') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);
    const leave = ownDraft('draft_matchday_u2_g60');
    await sendPendingDrafts();
    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();

    leave();
    await Promise.all([sendPendingDrafts(), sendPendingDrafts()]);
    expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(1);
  });

  it('superviviente: con dos equipos en una jornada se envía uno solo', async () => {
    put('draft_matchday_u2_g60', { 1: sign('1'), 2: sign('2'), 3: sign('1') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(1),
      fixture(2),
      fixture(3, { round: 'Jornada 2' }),
    ]);
    vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'SURVIVOR' } as never);

    await sendPendingDrafts();

    const sent = vi.mocked(api.submitMatchdayPredictions).mock.calls;
    expect(sent.map(([, items]) => items.map((item) => item.matchId))).toEqual([[2, 3]]);
    expect(get('draft_matchday_u2_g60')).toBeNull();
  });

  it.each([
    [
      'con la elección de la jornada cerrada',
      { locked: true, status: 'LIVE', predSign: '1' },
      'A no se guardó: tu elección de Jornada 1 ya estaba cerrada.',
    ],
    [
      'con el equipo usado en otra jornada',
      { round: 'Jornada 3', predSign: '1' },
      'A no se guardó: ya lo elegiste en Jornada 3.',
    ],
  ])('superviviente %s: se descarta solo esa, se dice y sale el resto', async (_, other, text) => {
    put('draft_matchday_u2_g60', { 2: sign('1'), 3: sign('1') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(1, { homeTeamId: 10, ...other }),
      fixture(2, { homeTeamId: 10 }),
      fixture(3, { round: 'Jornada 2', homeTeamId: 30 }),
    ]);
    vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'SURVIVOR' } as never);

    await sendPendingDrafts();

    const sent = vi.mocked(api.submitMatchdayPredictions).mock.calls;
    expect(sent.map(([, items]) => items.map((item) => item.matchId))).toEqual([[3]]);
    expect(get('draft_matchday_u2_g60')).toBeNull();
    expect(vi.mocked(toast.error).mock.calls).toEqual([[text]]);
    expect(toast.dismiss).toHaveBeenCalledWith('survivor-undo');
  });

  it('superviviente: cambiar de equipo y salir quita el de antes de los partidos ya pedidos', async () => {
    const round = queryKeys.matchdayFixtures('60', '2', 'Jornada 1');
    const other = queryKeys.matchdayFixtures('60', '2', 'Jornada 2');
    const before = [fixture(1, { predSign: '1' }), fixture(2)];
    queryClient.setQueryData(round, before);
    queryClient.setQueryData(other, [fixture(3, { round: 'Jornada 2', predSign: '2' })]);
    put('draft_matchday_u2_g60', { 1: sign(''), 2: sign('2') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue(before);
    vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'SURVIVOR' } as never);

    await sendPendingDrafts();

    const signs = (key: readonly unknown[]) =>
      queryClient.getQueryData<{ predSign: string | null }[]>(key)?.map((f) => f.predSign);
    expect(signs(round)).toEqual([null, '2']);
    expect(signs(other)).toEqual(['2']);
  });

  it('sin saber si es superviviente no se envía ni se da nada por guardado', async () => {
    const draft = { 1: sign('1') };
    put('draft_matchday_u2_g60', draft);
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);
    vi.mocked(api.fetchGroup).mockRejectedValue(new ApiError(503, 'caído'));

    await sendPendingDrafts();

    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();
    expect(get('draft_matchday_u2_g60')).toEqual(draft);
  });

  it('si manda lo elegido en otro dispositivo, los partidos se vuelven a pedir', async () => {
    const round = queryKeys.matchdayFixtures('60', '2', 'Jornada 1');
    queryClient.setQueryData(round, [fixture(1), fixture(2)]);
    put('draft_matchday_u2_g60', { 1: { ...sign('1'), known: ['||||'] } });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1, { predSign: '2' })]);

    await sendPendingDrafts();

    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(round)?.isInvalidated).toBe(true);
  });

  it('superviviente ya eliminado: lo pendiente se quita y se dice', async () => {
    put('draft_matchday_u2_g60', { 1: sign('1') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValueOnce(new ApiError(409, 'no'));
    vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'SURVIVOR' } as never);
    vi.mocked(api.fetchSurvivorStatus).mockResolvedValue({ eliminated: true } as never);

    await sendPendingDrafts();

    expect(get('draft_matchday_u2_g60')).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('A no se guardó: ya estás eliminado.');
  });

  it('lo de un partido cerrado se descarta avisando y el resto se envía', async () => {
    put('draft_matchday_u2_g60', { 1: sign('1'), 2: sign('2') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(1, { locked: true }),
      fixture(2),
    ]);

    await sendPendingDrafts();

    expect(vi.mocked(api.submitMatchdayPredictions).mock.calls[0][1]).toEqual([
      { matchId: 2, homeScore: null, awayScore: null, sign: '2' },
    ]);
    expect(toast.error).toHaveBeenCalledWith(
      'Una predicción no se guardó: el partido ya estaba cerrado.',
    );
  });

  it('con otro fallo del servidor el borrador se queda', async () => {
    put('draft_matchday_u2_g60', { 1: sign('1') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValue(new ApiError(503, 'caído'));

    await sendPendingDrafts();

    expect(get('draft_matchday_u2_g60')).toEqual({ 1: sign('1') });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('sin red no lo intenta, y sale al volver', async () => {
    put('draft_knockout_u2_g7', cup(['Rayo', null]));
    onlineManager.setOnline(false);
    await sendPendingDrafts();
    expect(api.fetchMe).not.toHaveBeenCalled();

    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(get('draft_knockout_u2_g7')).toBeNull());
    expect(api.createPrediction).toHaveBeenCalledWith(
      expect.objectContaining({ customRounds: [['Rayo', null]] }),
      '7',
    );
  });
});

describe('lo que no sale a la primera', () => {
  it('lo cambiado mientras la pantalla guardaba sale al cerrarla, cuando acaba ese envío', async () => {
    const key = 'draft_matchday_u2_g60';
    put(key, { 1: sign('1'), 2: sign('2') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(1, { predSign: '1' }),
      fixture(2),
    ]);
    const leave = ownDraft(key);
    let finish = () => {};
    void trackDraft(key, new Promise<void>((resolve) => (finish = resolve)));
    leave();
    await vi.waitFor(() => expect(api.fetchMe).toHaveBeenCalled());
    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();

    finish();
    await vi.waitFor(() => expect(get(key)).toBeNull());
    expect(vi.mocked(api.submitMatchdayPredictions).mock.calls).toEqual([
      ['60', [{ matchId: 2, homeScore: null, awayScore: null, sign: '2' }]],
    ]);
  });

  it.each([0, 429, 500, 503])('tras un %i se vuelve a probar solo', async (status) => {
    vi.useFakeTimers();
    try {
      put('draft_matchday_u2_g60', { 1: sign('1') });
      vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);
      vi.mocked(api.submitMatchdayPredictions)
        .mockReset()
        .mockRejectedValueOnce(new ApiError(status, 'caído'))
        .mockResolvedValue({} as never);
      await sendPendingDrafts();
      expect(get('draft_matchday_u2_g60')).not.toBeNull();
      await vi.advanceTimersByTimeAsync(61_000);
      expect(get('draft_matchday_u2_g60')).toBeNull();
      expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('al volver a la app se prueba otra vez', async () => {
    put('draft_matchday_u2_g60', { 1: sign('1') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);
    vi.mocked(api.submitMatchdayPredictions)
      .mockReset()
      .mockResolvedValue({} as never);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(get('draft_matchday_u2_g60')).toBeNull());
  });

  it('un borrador de otra versión no rompe el envío de los demás', async () => {
    localStorage.setItem('draft_matchday_u2_g59', '{roto');
    put('draft_knockout_u2_g7', { data: { customRounds: [] }, picks: [] });
    put('draft_race_u2_g64', []);
    put('draft_matchday_u2_g60', { 1: sign('1') });
    vi.mocked(api.fetchGrandPrixBoard).mockResolvedValue({ grandsPrix: [], drivers: [] } as never);
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);
    await sendPendingDrafts();
    expect(get('draft_matchday_u2_g60')).toBeNull();
  });
});

describe('cuadros', () => {
  it('no pisa el cruce que se cambió después desde otro dispositivo', async () => {
    put('draft_knockout_u2_g7', cup(['Rayo', 'Athletic'], [['Betis', null]]));
    // Mientras, en otro dispositivo se eligió «Dépor» en el segundo.
    saved([['Betis', 'Dépor']]);

    await sendPendingDrafts();

    expect(vi.mocked(api.createPrediction).mock.calls[0][0].customRounds).toEqual([
      ['Rayo', 'Dépor'],
    ]);
  });

  it('lo que ya llegó aunque se perdiera la respuesta no cuenta como cambio de otro', async () => {
    const sent = baseOf('knockout', { customRounds: [['Rayo', null]] });
    put('draft_knockout_u2_g7', cup(['Betis', null], [], [sent]));
    saved([['Rayo', null]]);

    await sendPendingDrafts();

    expect(vi.mocked(api.createPrediction).mock.calls[0][0].customRounds).toEqual([
      ['Betis', null],
    ]);
  });

  it('recuerda todos los intentos sin confirmar, no solo el último', async () => {
    const attempt = (team: string) => baseOf('knockout', { customRounds: [[team, null]] });
    put(
      'draft_knockout_u2_g7',
      cup(['Betis', null], [['Betis', null]], [attempt('Rayo'), attempt('Betis')]),
    );
    saved([['Rayo', null]]);

    await sendPendingDrafts();

    expect(vi.mocked(api.createPrediction).mock.calls[0][0].customRounds).toEqual([
      ['Betis', null],
    ]);
  });

  it('dice que se queda lo de otro dispositivo solo si pisa algo propio', async () => {
    put('draft_knockout_u2_g7', cup(['Rayo', null], [['Betis', null]]));
    saved([['Betis', 'Dépor']]);
    await sendPendingDrafts();
    expect(toast).not.toHaveBeenCalled();

    put('draft_custom_u2_g7', {
      base: baseOf('custom', null),
      data: { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [['T1']] },
    });
    saved([['T2']]);
    await sendPendingDrafts();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(get('draft_custom_u2_g7')).toBeNull();
  });

  const BASE = [['Uno', 'Tres', 'Cinco', 'Siete'], ['Uno', 'Cinco'], ['Uno']];
  const own = (customRounds: string[][], sent?: string[]) => ({
    base: baseOf('custom', { customRounds: BASE }),
    sent,
    at: 1,
    data: { user: 'Ana', prediction: 'Ana', r16: [], customRounds },
  });
  const OCHO = [['Uno', 'Tres', 'Cinco', 'Ocho'], ['Uno', 'Cinco'], ['Uno']];

  it('cuadro propio: si en otro dispositivo se cambió otro cruce, se envía para que se sumen', async () => {
    put('draft_custom_u2_g7', own(OCHO));
    saved([['Uno', 'Cuatro', 'Cinco', 'Siete'], ['Uno', 'Cinco'], ['Uno']]);

    await sendPendingDrafts();

    // El servidor deja lo del otro en los cruces que aquí siguen como se conocían.
    expect(vi.mocked(api.createPrediction).mock.calls[0][0]).toMatchObject({
      customRounds: OCHO,
      knownRounds: BASE,
    });
    expect(toast).not.toHaveBeenCalled();
    expect(get('draft_custom_u2_g7')).toBeNull();
  });

  const SEMI = [['Uno', 'Tres', 'Cinco', 'Siete'], ['Uno', 'Siete'], ['Uno']];
  it.each([
    ['el mismo cruce', SEMI, [['Uno', 'Tres', 'Seis', 'Siete'], ['Uno', 'Seis'], ['Uno']]],
    ['un cuadro imposible', SEMI, [['Uno', 'Tres', 'Cinco', 'Siete'], ['Uno', 'Cinco'], ['Cinco']]],
    ['otros cruces', OCHO, [['Uno', 'Tres'], ['Uno']]],
  ])('cuadro propio: con %s manda lo guardado después, y se dice', async (_, mine, theirs) => {
    put('draft_custom_u2_g7', own(mine));
    saved(theirs);

    await sendPendingDrafts();

    expect(api.createPrediction).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(get('draft_custom_u2_g7')).toBeNull();
  });

  describe('cuadro propio con un cruce ya empezado', () => {
    const lock = (tie: number) =>
      vi
        .mocked(api.fetchCustomLockState)
        .mockResolvedValue(
          lockState([[0, 1, 2, 3].map((one) => one === tie), [false, false], [false]]),
        );

    it('lo repone, envía el resto y lo dice una vez', async () => {
      put('draft_custom_u2_g7', own([['Uno', 'Cuatro', 'Cinco', 'Ocho'], ...BASE.slice(1)]));
      saved(BASE);
      lock(1);

      await sendPendingDrafts();

      expect(api.createPrediction).toHaveBeenCalledTimes(1);
      expect(vi.mocked(api.createPrediction).mock.calls[0][0]).toMatchObject({
        customRounds: OCHO,
        champion: 'Uno',
      });
      expect(toast).toHaveBeenCalledTimes(1);
      expect(toast).toHaveBeenCalledWith(
        'Lo que ya había empezado de tu cuadro se queda como lo tenías guardado.',
        { id: 'closed-part-7' },
      );
      expect(toast.error).not.toHaveBeenCalled();
      expect(get('draft_custom_u2_g7')).toBeNull();
    });

    it('sin nada guardado en lo que ha empezado, no dice que se queda', async () => {
      vi.mocked(api.fetchMyGroups).mockResolvedValue([{ id: 7, name: 'Amigos' }] as never);
      const groups = { A: ['Uno', 'Dos'], B: ['Tres', 'Cuatro'] };
      put('draft_custom_u2_g7', {
        base: baseOf('custom', null),
        data: { user: 'Ana', prediction: 'Ana', r16: [], groups, customRounds: [] },
      });
      vi.mocked(api.fetchCustomLockState).mockResolvedValue({
        lockedPicks: [],
        lockedGroups: ['A'],
        fullyLocked: false,
      } as never);

      await sendPendingDrafts();

      expect(vi.mocked(api.createPrediction).mock.calls[0][0].groups).toEqual({ B: groups.B });
      expect(toast).toHaveBeenCalledTimes(1);
      expect(toast).toHaveBeenCalledWith(
        'Lo que ya había empezado de tu cuadro de «Amigos» no se guardó.',
        { id: 'closed-part-7' },
      );
    });

    it('si solo se había cambiado ese, no envía nada', async () => {
      put('draft_custom_u2_g7', own([['Uno', 'Cuatro', 'Cinco', 'Siete'], ...BASE.slice(1)]));
      saved(BASE);
      lock(1);

      await sendPendingDrafts();

      expect(api.createPrediction).not.toHaveBeenCalled();
      expect(toast).toHaveBeenCalledTimes(1);
      expect(get('draft_custom_u2_g7')).toBeNull();
    });

    it('si lo cambió otro dispositivo, se suma sin avisar', async () => {
      const theirs = [['Dos', 'Tres', 'Cinco', 'Siete'], ['Dos', 'Cinco'], ['Dos']];
      put('draft_custom_u2_g7', own(OCHO));
      saved(theirs);
      lock(0);

      await sendPendingDrafts();

      expect(vi.mocked(api.createPrediction).mock.calls[0][0]).toMatchObject({
        customRounds: [['Dos', 'Tres', 'Cinco', 'Ocho'], ...theirs.slice(1)],
      });
      expect(toast).not.toHaveBeenCalled();
    });

    it('si queda a medias, guarda el borrador, no envía y dice una vez de qué liga es', async () => {
      vi.mocked(api.fetchMyGroups).mockResolvedValue([{ id: 7, name: 'Amigos' }] as never);
      const customRounds = [['Uno', 'Tres', 'Cinco', 'Siete'], ['Tres', 'Cinco'], ['Tres']];
      put('draft_custom_u2_g7', {
        ...own([['Dos', 'Cuatro', 'Cinco', 'Siete'], ['Dos', 'Cinco'], ['Dos']]),
        base: baseOf('custom', { customRounds }),
      });
      saved(customRounds);
      lock(0);

      await sendPendingDrafts();
      await sendPendingDrafts();

      expect(api.createPrediction).not.toHaveBeenCalled();
      expect(toast).toHaveBeenCalledTimes(1);
      expect(vi.mocked(toast).mock.calls[0][0]).toContain('«Amigos»');
      expect(get('draft_custom_u2_g7')).toMatchObject({
        picks: [['Uno', 'Cuatro', 'Cinco', 'Siete'], ['', 'Cinco'], ['']],
        data: null,
      });
    });
  });

  it('si el administrador cambió los cruces, lo dice una vez y deja lo elegido para su pantalla', async () => {
    put('draft_custom_u2_g7', { ...own(OCHO), picks: OCHO });
    saved(BASE);
    vi.mocked(api.fetchMyGroups).mockResolvedValue([{ id: 7, name: 'Amigos' }] as never);
    vi.mocked(api.createPrediction).mockRejectedValue(new ApiError(400, 'Ronda incompleta'));

    await sendPendingDrafts();
    await sendPendingDrafts();

    expect(api.createPrediction).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      'Han cambiado los cruces de tu cuadro de «Amigos»: revísalo en «Mi porra».',
      { id: 'closed-part-7' },
    );
    expect(get('draft_custom_u2_g7')).toMatchObject({ picks: OCHO, data: null });
    vi.mocked(api.createPrediction).mockReset();
  });

  it('sales de las eliminatorias mientras se rechaza un cruce empezado: lo demás se guarda', async () => {
    const draft = cup(['Rayo', 'Athletic']);
    put('draft_knockout_u2_g7', draft);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState([[true, false]]));
    vi.mocked(api.createPrediction).mockRejectedValueOnce(new ApiError(409, 'Ya ha empezado'));
    const leave = ownDraft('draft_knockout_u2_g7');
    const sent = submitBracket('knockout', '7', '2', draft.data as never, vi.fn());
    leave();

    await expect(sent).rejects.toThrow();
    await vi.waitFor(() => expect(api.createPrediction).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.createPrediction).mock.calls[1][0].customRounds).toEqual([
      [null, 'Athletic'],
    ]);
    await vi.waitFor(() => expect(get('draft_knockout_u2_g7')).toBeNull());
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('con el cuadro abierto, al volver la red se mira antes lo guardado', async () => {
    put('draft_knockout_u2_g7', cup(['Rayo', 'Athletic'], [['Betis', 'Athletic']]));
    const leave = ownDraft('draft_knockout_u2_g7');
    saved([['Betis', 'Dépor']]);

    resendBracket('knockout', '7', '2');

    await vi.waitFor(() => expect(get('draft_knockout_u2_g7')).toBeNull());
    expect(vi.mocked(api.createPrediction).mock.calls[0][0].customRounds).toEqual([
      ['Rayo', 'Dépor'],
    ]);
    leave();
  });

  const cut = [
    ['knockout', cup(['Rayo', 'Athletic'], [['Betis', 'Athletic']]), [['Betis', 'Athletic']]],
    ['custom', own(OCHO), BASE],
  ] as const;
  it.each(cut)(
    '%s: si la red se va mientras se mira lo guardado, el envío acaba y sale entero al volver',
    async (kind, draft, before) => {
      const key = `draft_${kind}_u2_g7`;
      put(key, draft);
      const leave = ownDraft(key);
      // La consulta se queda esperando a la red.
      let answer = () => {};
      vi.mocked(api.fetchMyPredictions).mockImplementation(
        () =>
          new Promise((resolve) => {
            answer = () =>
              resolve([{ key: '9', groupId: 7, data: { customRounds: before } }] as never);
          }),
      );
      resendBracket(kind, '7', '2');
      await vi.waitFor(() => expect(api.fetchMyPredictions).toHaveBeenCalled());
      onlineManager.setOnline(false);

      await vi.waitFor(() => expect(draftInFlight(key)).toBeUndefined());
      expect(get(key)).toEqual(draft);
      expect(api.createPrediction).not.toHaveBeenCalled();

      answer();
      saved(before as never);
      onlineManager.setOnline(true);
      resendBracket(kind, '7', '2');
      await vi.waitFor(() => expect(get(key)).toBeNull());
      expect(vi.mocked(api.createPrediction).mock.calls.map(([data]) => data.customRounds)).toEqual(
        [draft.data.customRounds],
      );
      leave();
    },
  );

  /*
   * Quién manda al volver la red. X: lo que había; M: lo elegido aquí; O: lo que otro dispositivo cambió además.
   * Fechas: X se guardó a 100 s, aquí se eligió a 200 s y la última columna es la fecha de lo que hay guardado.
   *
   *   envío de M          servidor  fecha       queda
   *   confirmado          M         205         M, sin enviar nada
   *   confirmado          X         300         X, sin enviar nada
   *   confirmado          X+O       300         X+O, sin enviar nada
   *   sin intentar        X         100         M
   *   sin intentar        X         300         M: aquí no se ha visto otra cosa que X
   *   sin respuesta       X         100         M: no llegó
   *   sin respuesta       M         205         M, sin enviar nada
   *   sin respuesta       X         300         X, y se avisa: llegó y se deshizo después
   *   sin respuesta       X         150         M: lo guardado es de antes de elegir M
   *   sin respuesta       X         sin fecha   M: no se puede saber
   *   sin respuesta       X+O       300         M+O: no se puede saber si M llegó. Las zonas no se suman: X+O, y se avisa
   */
  const kinds = {
    knockout: {
      X: { customRounds: [['Betis', 'Athletic']] },
      M: { customRounds: [['Rayo', 'Athletic']] },
      XO: { customRounds: [['Betis', 'Dépor']] },
    },
    custom: {
      X: { customRounds: BASE },
      M: { customRounds: OCHO },
      XO: { customRounds: [['Uno', 'Cuatro', 'Cinco', 'Siete'], ...BASE.slice(1)] },
    },
    zones: {
      X: { standings: { '': { top: [1, 2] } } },
      M: { standings: { '': { top: [1, 3] } } },
      XO: { standings: { '': { top: [1, 2], low: [4] } } },
    },
  };
  type Row = [
    sent: 'confirmado' | 'sin intentar' | 'sin respuesta' | 'ida y vuelta sin respuesta',
    server: 'X' | 'M' | 'XO',
    date: number | undefined,
    result: 'envía' | 'nada' | 'avisa',
  ];
  const TABLE: Row[] = [
    ['confirmado', 'M', 205, 'nada'],
    ['confirmado', 'X', 300, 'nada'],
    ['confirmado', 'XO', 300, 'nada'],
    ['sin intentar', 'X', 100, 'envía'],
    ['sin intentar', 'X', 300, 'envía'],
    ['sin respuesta', 'X', 100, 'envía'],
    ['sin respuesta', 'M', 205, 'nada'],
    ['sin respuesta', 'X', 300, 'avisa'],
    ['sin respuesta', 'X', 150, 'envía'],
    ['sin respuesta', 'X', undefined, 'envía'],
    // La vuelta a lo de antes también salió de aquí: no hay otro dispositivo.
    ['ida y vuelta sin respuesta', 'X', 300, 'envía'],
  ];
  describe.each(['knockout', 'custom', 'zones'] as const)(
    '%s: quién manda al volver la red',
    (kind) => {
      const { X, M } = kinds[kind];
      const key = `draft_${kind}_u2_g7`;
      const start = Date.now() - 1_000_000;
      const at = (seconds: number) => start + seconds * 1000;
      const data = { user: 'Ana', prediction: 'Ana', r16: [], ...M };
      const draft = (...sent: object[]) => ({
        base: baseOf(kind, X),
        baseAt: at(100),
        sent: sent.length ? sent.map((one) => baseOf(kind, one)) : undefined,
        at: at(200),
        times: { '0.0': { at: at(200) } },
        picks: 'customRounds' in M ? M.customRounds : [],
        games: [[null, null]],
        data,
      });
      const server = (content: object, date: number | undefined) =>
        vi
          .mocked(api.fetchMyPredictions)
          .mockResolvedValue([
            { key: '9', groupId: 7, data: content, chosenAt: date && at(date) },
          ] as never);
      beforeEach(() => {
        noteServerDate(new Date().toUTCString());
        vi.mocked(api.fetchCustomLockState).mockResolvedValue(
          kind === 'custom'
            ? lockState([[false, false, false, false], [false, false], [false]])
            : lockState(),
        );
      });
      afterEach(resetServerClockForTests);

      it.each([
        ...TABLE,
        ['sin respuesta', 'XO', 300, kind === 'zones' ? 'avisa' : 'envía'] as Row,
      ])('%s; en el servidor %s (%s): %s', async (sent, stored, date, result) => {
        if (sent === 'confirmado') {
          server(X, 100);
          await queryClient.fetchQuery(myPredictionsQuery(true));
          const stop = new QueryObserver(queryClient, myPredictionsQuery(true)).subscribe(() => {});
          put(key, draft());
          vi.mocked(api.createPrediction).mockResolvedValueOnce({ chosenAt: at(205) } as never);
          vi.mocked(api.fetchMyPredictions)
            .mockClear()
            .mockReturnValue(new Promise(() => {}));
          const request = submitBracket(kind, '7', '2', data as never);
          await vi.waitFor(() => expect(api.fetchMyPredictions).toHaveBeenCalled());
          onlineManager.setOnline(false);
          await request;
          // Aun sin releerlo, es lo que se enseña al volver a la pantalla y la base de lo que se toque después.
          const [mine] = queryClient.getQueryData(myPredictionsQuery(true).queryKey) ?? [];
          expect(mine).toMatchObject({ key: '9', data: M, chosenAt: at(205) });
          expect(knownSavedAt('7')).toBe(at(205));
          stop();
          vi.mocked(api.createPrediction).mockClear();
          onlineManager.setOnline(true);
        } else if (sent === 'sin intentar') put(key, draft());
        else put(key, sent === 'sin respuesta' ? draft(M) : draft(M, X));
        server(kinds[kind][stored], date);

        await sendPendingDrafts();

        expect(get(key)).toBeNull();
        const calls = vi.mocked(api.createPrediction).mock.calls;
        expect(calls).toHaveLength(result === 'envía' ? 1 : 0);
        expect(toast).toHaveBeenCalledTimes(result === 'avisa' ? 1 : 0);
        if (result !== 'envía') return;
        // Lo que otro cambió viaja ya sumado (cruces) o lo conserva el servidor: aquí consta como no tocado.
        if (kind === 'knockout' && stored === 'XO')
          expect(calls[0][0].customRounds).toEqual([['Rayo', 'Dépor']]);
        else expect(calls[0][0]).toMatchObject(M);
      });
    },
  );

  it('la primera porra guardada sin poder releerla ya consta como guardada', async () => {
    await queryClient.fetchQuery(myPredictionsQuery(true));
    const data = { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [['Rayo', null]] };
    vi.mocked(api.createPrediction).mockResolvedValueOnce({ id: 9, chosenAt: 5 } as never);
    await submitBracket('knockout', '7', '2', data as never);
    expect(queryClient.getQueryData(myPredictionsQuery(true).queryKey)).toMatchObject([
      { key: '9', groupId: 7, data, chosenAt: 5 },
    ]);
  });

  it.each([403, 404])(
    'un %i borra lo pendiente solo si ya no está en la liga, y lo dice',
    async (status) => {
      put('draft_matchday_u2_g60', { 1: sign('1') });
      vi.mocked(api.fetchMatchdayFixtures).mockRejectedValue(new ApiError(status, 'No'));
      vi.mocked(api.fetchMyGroups).mockResolvedValue([{ id: 60 }] as never);
      await sendPendingDrafts();
      expect(get('draft_matchday_u2_g60')).not.toBeNull();
      expect(toast.error).not.toHaveBeenCalled();

      vi.mocked(api.fetchMyGroups).mockResolvedValue([]);
      await sendPendingDrafts();
      expect(get('draft_matchday_u2_g60')).toBeNull();
      expect(toast.error).toHaveBeenCalledTimes(1);
    },
  );

  it('sabe si se guardó desde otro dispositivo', async () => {
    expect(await savedElsewhere('knockout', '7')).toBe(false);
    saved([['Rayo', null]]);
    await queryClient.fetchQuery(myPredictionsQuery(true));
    expect(await savedElsewhere('knockout', '7')).toBe(false);
    saved([['Rayo', 'Dépor']]);
    expect(await savedElsewhere('knockout', '7')).toBe(true);
    expect(await savedElsewhere('knockout', '7')).toBe(false);
  });

  it('un cruce ya cerrado se descarta avisando', async () => {
    put('draft_knockout_u2_g7', cup(['Rayo', null]));
    vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState([[true, false]]));

    await sendPendingDrafts();

    expect(api.createPrediction).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(get('draft_knockout_u2_g7')).toBeNull();
  });

  it('el cuadro propio a medias espera; completo se envía; si se cerró, se descarta', async () => {
    const data = { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [['T1']] };
    put('draft_custom_u2_g14', { base: baseOf('custom', null), groups: {}, picks: [['T1']] });
    await sendPendingDrafts();
    expect(api.createPrediction).not.toHaveBeenCalled();

    put('draft_custom_u2_g14', { ...get('draft_custom_u2_g14'), data });
    vi.mocked(api.createPrediction).mockRejectedValueOnce(
      new ApiError(409, 'El plazo ha finalizado.'),
    );
    await sendPendingDrafts();
    expect(toast.error).toHaveBeenCalledWith('El plazo ha finalizado.', { id: 'closed-14' });
    expect(get('draft_custom_u2_g14')).toBeNull();
  });
});

describe('Fórmula 1', () => {
  const pick = { first: 1, second: 2, third: 3, pole: 1, fastestLap: null };
  const board = (saved: unknown) =>
    vi.mocked(api.fetchGrandPrixBoard).mockResolvedValue({
      grandsPrix: [{ id: 5, name: 'GP', pick: saved }],
      drivers: [],
    } as never);

  it('envía la predicción que quedó pendiente', async () => {
    put('draft_race_u2_g64', { 5: { base: null, pick } });
    board(null);
    await sendPendingDrafts();
    expect(api.saveGrandPrixPick).toHaveBeenCalledWith('64', 5, pick);
    expect(get('draft_race_u2_g64')).toBeNull();
  });

  it.each([400, 409])('cerrada o no admitida (%i): se dice y no se repite', async (status) => {
    put('draft_race_u2_g64', { 5: { base: null, pick } });
    board(null);
    vi.mocked(api.saveGrandPrixPick).mockRejectedValueOnce(new ApiError(status, 'Cerrada'));
    await sendPendingDrafts();
    expect(toast.error).toHaveBeenCalledWith('Cerrada');
    expect(get('draft_race_u2_g64')).toBeNull();
  });

  it('si han quitado la carrera, se dice', async () => {
    put('draft_race_u2_g64', { 6: { base: null, pick } });
    board(null);
    await sendPendingDrafts();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(get('draft_race_u2_g64')).toBeNull();
  });

  it('no pisa la que se guardó después desde otro dispositivo', async () => {
    put('draft_race_u2_g64', { 5: { base: null, pick } });
    board({ ...pick, first: 9 });
    await sendPendingDrafts();
    expect(api.saveGrandPrixPick).not.toHaveBeenCalled();
    expect(get('draft_race_u2_g64')).toBeNull();
  });
});
