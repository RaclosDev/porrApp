import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useBracketAutosave } from '../../hooks/useBracketAutosave';
import * as api from '../../services/api';
import { onBracketMerged, type BracketDraftKind } from '../../services/pendingDrafts';
import { myPredictionsQuery } from '../../services/queries';
import { queryClient } from '../../services/queryClient';
import { queryKeys } from '../../services/queryKeys';
import type { PredictionData } from '../../types/api';

vi.mock('../../services/api');

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
  localStorage.clear();
  queryClient.clear();
  vi.resetAllMocks();
});
afterEach(() => queryClient.clear());

/** Lo que había, lo que se elige aquí y lo que queda guardado con lo del otro móvil. */
const cases: [BracketDraftKind, ...Partial<PredictionData>[]][] = [
  [
    'custom',
    { groups: {}, customRounds: [['A', 'C'], ['A']] },
    { groups: {}, customRounds: [['A', 'D'], ['A']] },
    { groups: {}, customRounds: [['B', 'D'], ['B']] },
  ],
  [
    'knockout',
    { customRounds: [['A', null]] },
    { customRounds: [['A', 'D']] },
    { customRounds: [['B', 'D']] },
  ],
  [
    'zones',
    { standings: { L: { top: [1] } } },
    { standings: { L: { top: [1, 2] } } },
    { standings: { L: { top: [2, 3] } } },
  ],
];

it.each(cases)(
  '%s: al releer lo guardado con lo de otro móvil no queda un borrador viejo que lo pise',
  async (kind, before, mine, merged) => {
    const saved = (data: object, predictionName: string) =>
      [{ key: '9', groupId: 7, data, predictionName }] as never;
    vi.mocked(api.fetchMyPredictions).mockResolvedValue(saved(before, ''));
    vi.mocked(api.createPrediction).mockResolvedValue({} as never);
    const onMerged = vi.fn();
    const stop = onBracketMerged(onMerged);
    const { result, rerender } = renderHook(
      ({ revision }) => {
        const server = useQuery(myPredictionsQuery(true)).data?.[0];
        // La clasificación tarda más que lo guardado.
        useQuery({
          queryKey: queryKeys.leaderboard('7'),
          queryFn: () => new Promise<never>(() => {}),
          initialData: [],
          staleTime: Infinity,
        });
        return useBracketAutosave({
          kind,
          groupId: '7',
          user: '2',
          revision,
          enabled: Boolean(server),
          data: { user: 'Ana', prediction: server?.predictionName ?? '', r16: [], ...mine },
          saved: server?.data,
          picks:
            kind === 'knockout'
              ? { picks: mine.customRounds, games: [[null, null]] }
              : { zones: mine.standings, picks: mine.customRounds },
        });
      },
      { wrapper, initialProps: { revision: 0 } },
    );
    await waitFor(() => expect(queryClient.getQueryData(queryKeys.myPredictions())).toBeDefined());
    vi.mocked(api.fetchMyPredictions).mockResolvedValue(saved(merged, 'Ana'));
    rerender({ revision: 1 });

    await waitFor(() => expect(onMerged).toHaveBeenCalledWith(`draft_${kind}_u2_g7`), {
      timeout: 3000,
    });
    expect(result.current.status).toBe('saved');
    // Salir ahora no reenvía nada.
    expect(localStorage.getItem(`draft_${kind}_u2_g7`)).toBeNull();
    await act(() => new Promise((done) => setTimeout(done, 800)));
    expect(api.createPrediction).toHaveBeenCalledTimes(1);
    stop();
  },
);
