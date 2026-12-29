import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCustomLock } from '../../hooks/useCustomLock';
import { fetchCustomLockState } from '../../services/api';

vi.mock('../../services/api');
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  focusManager.setFocused(undefined);
});

it('mira el cierre justo cuando toca, sin esperar al minuto', async () => {
  vi.useFakeTimers();
  const state = (locked: boolean, nextLockAt: string | null) =>
    ({ mode: 'PER_MATCH', lockedGroups: [], lockedPicks: [[locked]], nextLockAt }) as never;
  vi.mocked(fetchCustomLockState)
    .mockResolvedValueOnce(state(false, new Date(Date.now() + 10_000).toISOString()))
    .mockResolvedValue(state(true, null));
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, unmount } = renderHook(() => useCustomLock('7'), { wrapper });

  await act(() => vi.advanceTimersByTimeAsync(9_000));
  expect(result.current.pickLocked(0, 0)).toBe(false);
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(result.current.pickLocked(0, 0)).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(fetchCustomLockState).toHaveBeenCalledTimes(2);
  unmount();
});

it.each([
  ['mira el cierre al volver a la app', false, 2],
  ['con todo cerrado ya no hace falta', true, 1],
])('%s', async (_, fullyLocked, times) => {
  vi.mocked(fetchCustomLockState)
    .mockReset()
    .mockResolvedValue({
      mode: 'PER_MATCH',
      lockedGroups: [],
      lockedPicks: [],
      fullyLocked,
    } as never);
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: 300_000, refetchOnWindowFocus: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, unmount } = renderHook(() => useCustomLock('7'), { wrapper });
  await vi.waitFor(() => expect(result.current.state).toBeDefined());

  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  expect(fetchCustomLockState).toHaveBeenCalledTimes(times);
  unmount();
});
