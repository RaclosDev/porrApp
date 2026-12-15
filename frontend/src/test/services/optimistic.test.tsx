import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { applyOptimistic, togetherOptimistic } from '../../services/optimistic';

const key = ['lista'];
const without = (id: number) => (items: { id: number }[]) => items.filter((item) => item.id !== id);

function setup(server: () => Promise<{ id: number }[]>) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const fetch = vi.fn(server);
  const seen: number[][] = [];
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    () => {
      const query = useQuery({ queryKey: key, queryFn: fetch });
      if (query.data) seen.push(query.data.map((item) => item.id));
      return query;
    },
    { wrapper },
  );
  return { client, fetch, seen, hook };
}

describe('applyOptimistic', () => {
  it('pinta el cambio al momento y deja de proteger al soltarlo', async () => {
    const { client, hook } = setup(async () => [{ id: 1 }, { id: 2 }]);
    await waitFor(() => expect(hook.result.current.data).toHaveLength(2));
    const change = await applyOptimistic(client, { queryKey: key, update: without(1) });
    await waitFor(() => expect(hook.result.current.data).toEqual([{ id: 2 }]));
    change.release();
    await act(async () => {
      await client.invalidateQueries({ queryKey: key });
    });
    // Ya sin protección, lo que llega es la verdad del servidor.
    await waitFor(() => expect(hook.result.current.data).toEqual([{ id: 1 }, { id: 2 }]));
  });

  it('al rechazarlo, la consulta vuelve a lo que tenía y se pide de nuevo', async () => {
    const { client, fetch, hook } = setup(async () => [{ id: 1 }, { id: 2 }]);
    await waitFor(() => expect(hook.result.current.data).toHaveLength(2));
    const change = await applyOptimistic(client, { queryKey: key, update: without(1) });
    await waitFor(() => expect(hook.result.current.data).toHaveLength(1));
    act(() => change.rollback());
    await waitFor(() => expect(hook.result.current.data).toEqual([{ id: 1 }, { id: 2 }]));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it('una petición en vuelo se cancela y su respuesta anterior al cambio no lo pisa', async () => {
    let release!: (items: { id: number }[]) => void;
    const first = [{ id: 1 }, { id: 2 }];
    const { client, hook } = setup(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    act(() => release?.(first));
    await waitFor(() => expect(hook.result.current.data).toEqual(first));
    await act(async () => void client.invalidateQueries({ queryKey: key }));
    const change = await applyOptimistic(client, { queryKey: key, update: without(1) });
    await act(async () => release(first));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(hook.result.current.data).toEqual([{ id: 2 }]);
    change.release();
  });

  it('una invalidación a mitad de camino (el servidor aún no aplicó el cambio) no resucita lo borrado ni lo muestra ni un instante', async () => {
    const { client, seen, hook } = setup(async () => [{ id: 1 }, { id: 2 }]);
    await waitFor(() => expect(hook.result.current.data).toHaveLength(2));
    const change = await applyOptimistic(client, { queryKey: key, update: without(1) });
    seen.length = 0;
    await act(async () => {
      await client.invalidateQueries({ queryKey: key });
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(hook.result.current.data).toEqual([{ id: 2 }]);
    // Ningún pintado intermedio con el elemento borrado.
    expect(seen.every((ids) => !ids.includes(1))).toBe(true);
    change.release();
  });

  it('sin datos en la consulta no hace nada y no falla al deshacer', async () => {
    const client = new QueryClient();
    const change = await applyOptimistic(client, { queryKey: key, update: without(1) });
    change.rollback();
    change.release();
    expect(client.getQueryData(key)).toBeUndefined();
  });

  it('varios cambios se aceptan o se rechazan juntos', async () => {
    const client = new QueryClient();
    client.setQueryData(['a'], [{ id: 1 }]);
    client.setQueryData(['b'], [{ id: 1 }, { id: 2 }]);
    const change = togetherOptimistic([
      await applyOptimistic(client, { queryKey: ['a'], update: without(1) }),
      await applyOptimistic(client, { queryKey: ['b'], update: without(2) }),
    ]);
    expect(client.getQueryData(['a'])).toEqual([]);
    expect(client.getQueryData(['b'])).toEqual([{ id: 1 }]);
    change.rollback();
    expect(client.getQueryData(['a'])).toEqual([{ id: 1 }]);
    expect(client.getQueryData(['b'])).toEqual([{ id: 1 }, { id: 2 }]);
  });
});
