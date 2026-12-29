import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCustomLock } from '../../hooks/useCustomLock';
import { queryKeys } from '../../services/queryKeys';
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
  const { result, rerender, unmount } = renderHook(() => useCustomLock('7'), { wrapper });

  await act(() => vi.advanceTimersByTimeAsync(9_000));
  expect(result.current.pickLocked(0, 0)).toBe(false);
  // Un repintado entre la hora y el segundo de margen no lo retrasa.
  await act(() => vi.advanceTimersByTimeAsync(1_500));
  rerender();
  await act(() => vi.advanceTimersByTimeAsync(1_500));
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

it('al cerrarse algo olvida las predicciones ajenas pedidas antes', async () => {
  const state = (locked: boolean) =>
    ({ mode: 'PER_MATCH', lockedGroups: [], lockedPicks: [[locked]] }) as never;
  vi.mocked(fetchCustomLockState).mockReset().mockResolvedValue(state(false));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
  const saved = [queryKeys.predictions('7'), queryKeys.predictionViewer(4)];
  saved.forEach((key) => client.setQueryData(key, ['antes']));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, unmount } = renderHook(() => useCustomLock('7'), { wrapper });
  await vi.waitFor(() => expect(result.current.state).toBeDefined());

  await act(() => result.current.retry());
  expect(saved.map((key) => client.getQueryData(key))).toEqual([['antes'], ['antes']]);

  vi.mocked(fetchCustomLockState).mockResolvedValue(state(true));
  await act(() => result.current.retry());
  expect(saved.map((key) => client.getQueryData(key))).toEqual([undefined, undefined]);
  unmount();
});

it('quien movió un partido, cerrado ya para él, las vuelve a pedir cuando se cierra para todos', async () => {
  vi.useFakeTimers();
  const lock = (locked: boolean, nextLockAt: string | null) => ({
    mode: 'PER_MATCH',
    lockedGroups: [],
    lockedPicks: [[locked]],
    fullyLocked: locked,
    nextLockAt,
  });
  const soon = new Date(Date.now() + 10_000).toISOString();
  vi.mocked(fetchCustomLockState)
    .mockReset()
    .mockResolvedValueOnce({ ...lock(true, null), shared: lock(false, soon) } as never)
    .mockResolvedValue({ ...lock(true, null), shared: null } as never);
  const client = new QueryClient();
  const key = queryKeys.predictions('7');
  client.setQueryData(key, ['antes']);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { unmount } = renderHook(() => useCustomLock('7'), { wrapper });

  await act(() => vi.advanceTimersByTimeAsync(9_000));
  expect(client.getQueryData(key)).toEqual(['antes']);
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(client.getQueryData(key)).toBeUndefined();
  unmount();
});

it('si se cerró algo con la pantalla cerrada, al volver no espera al minuto', async () => {
  const state = (nextLockAt: string | null) =>
    ({ mode: 'PER_MATCH', lockedGroups: [], lockedPicks: [[!nextLockAt]], nextLockAt }) as never;
  vi.mocked(fetchCustomLockState).mockReset().mockResolvedValue(state(null));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
  client.setQueryData(
    queryKeys.customLockState('7'),
    state(new Date(Date.now() - 60_000).toISOString()),
    { updatedAt: Date.now() - 120_000 },
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, unmount } = renderHook(() => useCustomLock('7'), { wrapper });
  await vi.waitFor(() => expect(result.current.pickLocked(0, 0)).toBe(true));
  unmount();
});
