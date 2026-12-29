import { onlineManager, QueryObserver } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import {
  baseOf,
  onBracketMerged,
  sendPendingDrafts,
  submitBracket,
} from '../../services/pendingDrafts';
import { myPredictionsQuery } from '../../services/queries';
import { queryClient } from '../../services/queryClient';
import { noteServerDate, resetServerClockForTests } from '../../services/serverClock';
import { useAppStore } from '../../store/useAppStore';
import { chosenTime } from '../../utils/chosenAt';
import { OVERRIDDEN_TEXT } from '../../utils/unsentMatchday';

vi.mock('../../services/api');
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-24T12:00:00Z');
const put = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
const get = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');
const pick = (sign: string, extra = {}) => ({ homeScore: '', awayScore: '', sign, ...extra });
const fixture = (matchId: number, fields = {}) =>
  ({
    matchId,
    round: 'Jornada 1',
    homeTeam: 'A',
    awayTeam: 'B',
    locked: false,
    ...fields,
  }) as never;
const KNOWN_EMPTY = ['||||'];
const MATCHDAY = 'draft_matchday_u2_g60';
const KNOCKOUT = 'draft_knockout_u2_g7';
const signs = () =>
  vi
    .mocked(api.submitMatchdayPredictions)
    .mock.calls.map(([, items]) => items.map(({ matchId, sign }) => [matchId, sign]));
const visible = (hidden: boolean) =>
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.resetAllMocks();
  localStorage.clear();
  queryClient.clear();
  onlineManager.setOnline(true);
  visible(false);
  noteServerDate(new Date(NOW).toUTCString());
  useAppStore.setState({ userId: '2', userName: 'Ana', isAuthenticated: true, isDemoMode: false });
  vi.mocked(api.fetchMe).mockResolvedValue({ userId: 2 } as never);
  vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
  vi.mocked(api.fetchMyGroups).mockResolvedValue([]);
  vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'MATCH_DAY' } as never);
  vi.mocked(api.createPrediction).mockResolvedValue({} as never);
  vi.mocked(api.submitMatchdayPredictions).mockResolvedValue({} as never);
  vi.mocked(api.fetchCustomLockState).mockResolvedValue({
    lockedPicks: [[false, false]],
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
  } as never);
});
afterEach(async () => {
  // Deja la cola sin reintentos pendientes para la siguiente prueba.
  localStorage.clear();
  await sendPendingDrafts();
  useAppStore.setState({ isAuthenticated: false });
  resetServerClockForTests();
  vi.useRealTimers();
});

describe('dos dispositivos: gana lo elegido más tarde (caso 20)', () => {
  const send = async (choice: object, predChosenAt?: number) => {
    put(MATCHDAY, { 1: pick('1', { known: KNOWN_EMPTY, ...choice }) });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(1, { predSign: '2', predChosenAt }),
    ]);
    await sendPendingDrafts();
  };

  it('lo de aquí, si se eligió después, y dice cuándo', async () => {
    await send({ at: NOW - HOUR }, NOW - 2 * HOUR);
    expect(api.submitMatchdayPredictions).toHaveBeenCalledWith('60', [
      { matchId: 1, homeScore: null, awayScore: null, sign: '1', chosenAt: NOW - HOUR },
    ]);
    expect(toast).not.toHaveBeenCalled();
  });

  it.each([
    ['se eligió antes', { at: NOW - 2 * HOUR }, NOW - HOUR],
    ['su hora está en el futuro', { at: NOW + HOUR }, NOW - HOUR],
    ['la del reloj del móvil también', { device: NOW + HOUR }, NOW - HOUR],
    ['es de una versión sin hora', {}, NOW - HOUR],
    ['el servidor no dice la suya', { at: NOW - HOUR }, undefined],
  ])('lo del otro, si %s', async (_, choice, theirs) => {
    await send(choice, theirs);
    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(OVERRIDDEN_TEXT, { id: 'overridden' });
    expect(OVERRIDDEN_TEXT).not.toContain('después');
    expect(get(MATCHDAY)).toBeNull();
  });

  it('con el reloj del móvil una hora adelantado la cuenta sale igual', () => {
    noteServerDate(new Date(NOW - HOUR).toUTCString());
    expect(chosenTime({ device: NOW - HOUR })).toBe(NOW - 2 * HOUR);
  });

  it('superviviente: otro partido de la jornada elegido más tarde se queda; antes, se cambia', async () => {
    vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'SURVIVOR' } as never);
    const mine = { 1: pick('1', { known: KNOWN_EMPTY, at: NOW - 2 * HOUR }) };
    put(MATCHDAY, mine);
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(1),
      fixture(2, { predSign: '2', predChosenAt: NOW - HOUR }),
    ]);
    await sendPendingDrafts();
    expect(api.submitMatchdayPredictions).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);

    put(MATCHDAY, mine);
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(1),
      fixture(2, { predSign: '2', predChosenAt: NOW - 3 * HOUR }),
    ]);
    await sendPendingDrafts();
    expect(signs()).toEqual([[[1, '1']]]);
  });

  it('en una liga normal otro partido más reciente no quita nada', async () => {
    vi.mocked(api.fetchGroup).mockResolvedValue({ poolFormat: 'MATCH_DAY' } as never);
    put(MATCHDAY, { 1: pick('1', { known: KNOWN_EMPTY, at: NOW - 2 * HOUR }) });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(1),
      fixture(2, { predSign: '2', predChosenAt: NOW - HOUR }),
    ]);
    await sendPendingDrafts();
    expect(signs()).toEqual([[[1, '1']]]);
  });

  const saved = (customRounds: (string | null)[][], chosenAt?: number | null) =>
    vi
      .mocked(api.fetchMyPredictions)
      .mockResolvedValue([{ key: '9', groupId: 7, data: { customRounds }, chosenAt }] as never);

  it('eliminatorias: cruce a cruce', async () => {
    put(KNOCKOUT, {
      base: '[[],[]]',
      picks: [['Rayo', 'Athletic']],
      games: [[null, null]],
      times: { '0.0': { at: NOW - HOUR }, '0.1': { at: NOW - 3 * HOUR } },
      data: { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [['Rayo', 'Athletic']] },
    });
    saved([['Betis', 'Dépor']], NOW - 2 * HOUR);
    await sendPendingDrafts();
    expect(vi.mocked(api.createPrediction).mock.calls[0][0].customRounds).toEqual([
      ['Rayo', 'Dépor'],
    ]);
  });

  it.each([
    ['más tarde', NOW - 2 * HOUR, 1],
    ['después de una fecha que aún no se guardaba', null, 1],
    ['antes', NOW - 1, 0],
  ])('cuadro entero elegido aquí %s', async (_, theirs, sent) => {
    put('draft_custom_u2_g7', {
      base: baseOf('custom', null),
      at: NOW - HOUR,
      data: { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [['T1']] },
    });
    saved([['T2']], theirs);
    await sendPendingDrafts();
    expect(api.createPrediction).toHaveBeenCalledTimes(sent);
    expect(get('draft_custom_u2_g7')).toBeNull();
  });

  it.each([
    [NOW - 2 * HOUR, 1],
    [NOW - 1, 0],
  ])('Fórmula 1, con la otra elegida a las %i', async (pickChosenAt, sent) => {
    const race = { first: 1, second: 2, third: 3, pole: 1, fastestLap: null };
    put('draft_race_u2_g64', { 5: { base: null, pick: race, at: NOW - HOUR } });
    vi.mocked(api.saveGrandPrixPick).mockResolvedValue({ grandsPrix: [], drivers: [] } as never);
    vi.mocked(api.fetchGrandPrixBoard).mockResolvedValue({
      grandsPrix: [{ id: 5, name: 'GP', pick: { ...race, first: 9 }, pickChosenAt }],
      drivers: [],
    } as never);
    await sendPendingDrafts();
    expect(api.saveGrandPrixPick).toHaveBeenCalledTimes(sent);
    expect(get('draft_race_u2_g64')).toBeNull();
  });
});

describe('casos 41 a 43', () => {
  it('más de 200 predicciones salen en tandas, y lo ya enviado no se repite si una falla', async () => {
    const ids = Array.from({ length: 450 }, (_, index) => index + 1);
    put(MATCHDAY, Object.fromEntries(ids.map((id) => [id, pick('1')])));
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue(ids.map((id) => fixture(id)));
    vi.mocked(api.submitMatchdayPredictions)
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new ApiError(503, 'caído'));
    await sendPendingDrafts();
    expect(Object.keys(get(MATCHDAY))).toHaveLength(250);

    await vi.advanceTimersByTimeAsync(61_000);
    expect(signs().map((items) => items.length)).toEqual([200, 200, 200, 50]);
    expect(get(MATCHDAY)).toBeNull();
  });

  it('quitar sin red la única elección de unas eliminatorias también se envía', async () => {
    put(KNOCKOUT, {
      base: baseOf('knockout', { customRounds: [['Rayo', null]] }),
      picks: [[null, null]],
      games: [[null, null]],
      data: null,
    });
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([
      { key: '9', groupId: 7, data: { customRounds: [['Rayo', null]] } },
    ] as never);
    await sendPendingDrafts();
    expect(vi.mocked(api.createPrediction).mock.calls[0][0].customRounds).toEqual([]);
    expect(get(KNOCKOUT)).toBeNull();
  });

  it('cada envío de unas eliminatorias dice lo que creía guardado', async () => {
    const data = { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [['Betis', null]] };
    put(KNOCKOUT, { base: '[[["Rayo",null]],[]]', data });
    await submitBracket('knockout', '7', '2', data);
    expect(vi.mocked(api.createPrediction).mock.calls[0][0]).toMatchObject({
      customRounds: [['Betis', null]],
      knownRounds: [['Rayo', null]],
      knownSeriesGames: [],
    });
  });

  it('deshacer un cambio cuya respuesta se perdió no se toma por un cruce sin tocar', async () => {
    const send = (name: string) => {
      const data = { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [[name, null]] };
      put(KNOCKOUT, { ...get(KNOCKOUT), base: '[[["Rayo",null]],[]]', data });
      return submitBracket('knockout', '7', '2', data);
    };
    vi.mocked(api.createPrediction).mockRejectedValueOnce(new ApiError(502, 'Sin respuesta'));
    await expect(send('Betis')).rejects.toThrow();
    await send('Rayo');
    const [first, second] = vi.mocked(api.createPrediction).mock.calls.map(([body]) => body);
    expect(first.knownRounds).toEqual([['Rayo', null]]);
    expect(second.customRounds).toEqual([['Rayo', null]]);
    expect(second.knownRounds).toEqual([['Betis', null]]);
  });

  it('el reintento tras un envío fallido sigue diciendo qué cruces no se han tocado', async () => {
    const send = (customRounds: (string | null)[][]) => {
      const data = { user: 'Ana', prediction: 'Ana', r16: [], customRounds };
      put(KNOCKOUT, { ...get(KNOCKOUT), base: '[[[null,null,null]],[]]', data });
      return submitBracket('knockout', '7', '2', data);
    };
    vi.mocked(api.createPrediction).mockRejectedValueOnce(new ApiError(502, 'Sin respuesta'));
    await expect(send([['Betis', null, null]])).rejects.toThrow();
    await send([['Betis', 'Dépor', null]]);
    const body = vi.mocked(api.createPrediction).mock.calls[1][0];
    expect(body.knownRounds).toEqual([[null, null, null]]);
  });

  it('si el servidor suma lo de otro móvil, avisa a la pantalla para que lo enseñe', async () => {
    const own = { user: 'Ana', prediction: 'Ana', r16: [], groups: {} };
    const mine = { ...own, customRounds: [['T1', 'HLE'], ['T1']] };
    const stop = new QueryObserver(queryClient, myPredictionsQuery(true)).subscribe(() => {});
    const merged = vi.fn();
    const stopMerges = onBracketMerged(merged);
    const send = async (customRounds: string[][]) => {
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([
        { key: '9', groupId: 7, data: { groups: {}, customRounds } },
      ] as never);
      put('draft_custom_u2_g7', { base: baseOf('custom', null), data: mine });
      await submitBracket('custom', '7', '2', mine);
    };
    await send(mine.customRounds);
    expect(merged).not.toHaveBeenCalled();
    await send([['T1', 'DK'], ['T1']]);
    expect(merged).toHaveBeenCalledExactlyOnceWith('draft_custom_u2_g7');
    stop();
    stopMerges();
  });

  it('el cuadro propio y las zonas también dicen lo que creían guardado', async () => {
    const own = { user: 'Ana', prediction: 'Ana', r16: [], groups: {}, customRounds: [['T1']] };
    put('draft_custom_u2_g7', {
      base: baseOf('custom', { groups: { A: ['x', 'y'] }, customRounds: [['T2']] }),
      data: own,
    });
    await submitBracket('custom', '7', '2', own);
    const zones = { ...own, customRounds: undefined, standings: { L: { top: [1, 2] } } };
    put('draft_zones_u2_g7', {
      base: baseOf('zones', { standings: { L: { top: [1], playoff: [3] } } }),
      sent: [baseOf('zones', { standings: { L: { top: [1, 2, 4] } } })],
      data: zones,
    });
    await submitBracket('zones', '7', '2', zones);
    const [first, second] = vi.mocked(api.createPrediction).mock.calls.map(([body]) => body);
    expect(first).toMatchObject({ knownGroups: { A: ['x', 'y'] }, knownRounds: [['T2']] });
    // El 4 pudo llegar a guardarse y aquí se quitó: cuenta como tocado.
    expect(second.knownStandings).toEqual({ L: { top: [1, 4], playoff: [3] } });
  });
});
