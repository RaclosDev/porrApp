import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { useScorerPick } from '../../hooks/useScorerPick';
import { fetchScorerPicks, fetchScorerPickState } from '../../services/api';
import { queryKeys } from '../../services/queryKeys';

vi.mock('../../services/api');

it('al cerrarse el pichichi no enseña la lista pedida antes, que solo trae el propio', async () => {
  const state = (locked: boolean) => ({ enabled: true, locked, canResolve: true }) as never;
  const own = { userId: 1 };
  vi.mocked(fetchScorerPickState).mockResolvedValue(state(false));
  vi.mocked(fetchScorerPicks).mockResolvedValue([own] as never);
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useScorerPick('7', true), { wrapper });
  await waitFor(() => expect(result.current.picks).toHaveLength(1));

  let answer = (_picks: never) => {};
  vi.mocked(fetchScorerPicks).mockReturnValue(new Promise((resolve) => (answer = resolve)));
  act(() => void client.setQueryData(queryKeys.scorerPick('7'), state(true)));
  await waitFor(() => expect(result.current.state?.locked).toBe(true));
  expect(result.current.picksLoading).toBe(true);
  expect(result.current.picks).toEqual([]);
  answer([own, { userId: 2 }] as never);
  await waitFor(() => expect(result.current.picks).toHaveLength(2));
});
