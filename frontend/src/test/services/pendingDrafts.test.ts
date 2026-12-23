import { onlineManager } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import { baseOf, ownDraft, resendBracket, sendPendingDrafts } from '../../services/pendingDrafts';
import { queryClient } from '../../services/queryClient';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../services/api');
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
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
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValueOnce(new ApiError(400, 'una'));
    vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'SURVIVOR' } as never);

    await sendPendingDrafts();

    const sent = vi.mocked(api.submitMatchdayPredictions).mock.calls;
    expect(sent.map(([, items]) => items.map((item) => item.matchId))).toEqual([
      [1, 2, 3],
      [2, 3],
    ]);
    expect(get('draft_matchday_u2_g60')).toBeNull();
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

  it('lo de una liga en la que ya no está se borra', async () => {
    put('draft_matchday_u2_g60', { 1: sign('1') });
    vi.mocked(api.fetchMatchdayFixtures).mockRejectedValue(new ApiError(403, 'No es tu liga'));
    await sendPendingDrafts();
    expect(get('draft_matchday_u2_g60')).toBeNull();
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
    expect(toast.error).toHaveBeenCalledWith('El plazo ha finalizado.');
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

  it('no pisa la que se guardó después desde otro dispositivo', async () => {
    put('draft_race_u2_g64', { 5: { base: null, pick } });
    board({ ...pick, first: 9 });
    await sendPendingDrafts();
    expect(api.saveGrandPrixPick).not.toHaveBeenCalled();
    expect(get('draft_race_u2_g64')).toBeNull();
  });
});
