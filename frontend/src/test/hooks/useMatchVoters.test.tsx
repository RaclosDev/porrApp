import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { useMatchVoters, votersLoading } from '../../hooks/useMatchVoters';
import * as api from '../../services/api';

vi.mock('../../services/api', () => ({ fetchMatchVoters: vi.fn() }));

const show = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useMatchVoters('1', [10, 11], [10, 11]), { wrapper }).result;
};

it('guarda el hueco mientras carga y también en los partidos que nadie predijo', async () => {
  const voter = { userId: 1, name: 'Ana', avatarUrl: null };
  vi.mocked(api.fetchMatchVoters).mockResolvedValue([
    { matchId: 10, home: [voter], draw: [], away: [] },
  ]);
  const result = show();
  expect(votersLoading(result.current.get(10))).toBe(true);
  await waitFor(() => expect(result.current.get(10)?.home).toHaveLength(1));
  expect(result.current.get(11)).toEqual({ matchId: 11, home: [], draw: [], away: [] });
  expect(votersLoading(result.current.get(11))).toBe(false);
});

it('si falla no deja huecos cargando para siempre', async () => {
  vi.mocked(api.fetchMatchVoters).mockRejectedValue(new Error('500'));
  const result = show();
  await waitFor(() => expect(result.current.size).toBe(0));
});
