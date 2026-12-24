import { onlineManager } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import { sendPendingDrafts } from '../../services/pendingDrafts';
import { queryClient } from '../../services/queryClient';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../services/api');
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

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
  useAppStore.setState({ userId: '2', userName: 'Ana', isAuthenticated: true, isDemoMode: false });
  vi.mocked(api.fetchMe).mockResolvedValue({ userId: 2 } as never);
  vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
  vi.mocked(api.fetchMyGroups).mockResolvedValue([]);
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
  vi.useRealTimers();
});

describe('reintentos con el servidor caído (nº 336)', () => {
  const minutes = (count: number) => vi.advanceTimersByTimeAsync(count * 60_000);
  const tries = () => vi.mocked(api.submitMatchdayPredictions).mock.calls.length;
  const down = async () => {
    put(MATCHDAY, { 1: pick('1') });
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1)]);
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValue(new ApiError(503, 'caído'));
    await sendPendingDrafts();
  };

  it('cada vez espera el doble, hasta media hora', async () => {
    await down();
    const at: number[] = [];
    for (let minute = 1; minute <= 125; minute++) {
      const before = tries();
      await minutes(1);
      if (tries() > before) at.push(minute);
    }
    expect(at).toEqual([1, 3, 7, 15, 31, 61, 91, 121]);
    expect(get(MATCHDAY)).not.toBeNull();
  });

  it('oculta no prueba nada; al volver a la pantalla o a la red, al momento y desde cero', async () => {
    await down();
    await minutes(3);
    expect(tries()).toBe(3);
    visible(true);
    await minutes(600);
    expect(tries()).toBe(3);

    visible(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(tries()).toBe(4);
    await minutes(1);
    expect(tries()).toBe(5);

    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(tries()).toBe(6);
  });

  it('eliminatorias: el aviso sale una vez aunque el envío falle varias', async () => {
    put(KNOCKOUT, {
      base: '[[],[]]',
      picks: [['Rayo', 'Athletic']],
      games: [[null, null]],
      data: { user: 'Ana', prediction: 'Ana', r16: [], customRounds: [['Rayo', 'Athletic']] },
    });
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([
      { key: '9', groupId: 7, data: { customRounds: [[null, 'Dépor']] } },
    ] as never);
    vi.mocked(api.createPrediction).mockRejectedValue(new ApiError(503, 'caído'));
    await sendPendingDrafts();
    await minutes(10);
    expect(vi.mocked(api.createPrediction).mock.calls.length).toBeGreaterThan(2);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createPrediction).mock.lastCall?.[0].customRounds).toEqual([
      ['Rayo', 'Dépor'],
    ]);
  });
});
