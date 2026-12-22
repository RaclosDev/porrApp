import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useContentReady } from '../../hooks/useContentReady';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('espera a que lleguen los datos de la pantalla y un momento más', async () => {
  const client = new QueryClient();
  let respond: (value: string) => void = () => {};
  const { result } = renderHook(
    () => {
      useQuery({
        queryKey: ['partidos'],
        queryFn: () => new Promise<string>((resolve) => (respond = resolve)),
      });
      return useContentReady();
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );

  await advance(5000);
  expect(result.current).toBe(false);

  await act(async () => respond('listo'));
  await advance(100);
  expect(result.current).toBe(false);
  await advance(1000);
  expect(result.current).toBe(true);
});
