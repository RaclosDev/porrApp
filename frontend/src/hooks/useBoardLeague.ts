import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchBoardLeague, type BoardLeague, type BoardMatch } from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';
import { errorMessage } from '../utils/errors';

/**
 * Una liga de juegos de mesa, compartida por Mesa, Partida, Ranking, Historial y Liga. `change`
 * ejecuta un cambio que devuelve la liga y la deja como la visible; `changeMatch`, uno que devuelve
 * una partida, que se guarda en su hoja y refresca la Mesa.
 */
export function useBoardLeague(leagueId: string | null) {
  const id = leagueId ?? '';
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: queryKeys.tracker(id),
    queryFn: () => fetchBoardLeague(id),
    enabled: id !== '',
    retry: false,
  });

  const run = async <T>(action: () => Promise<T>, failure: string): Promise<T | null> => {
    setBusy(true);
    try {
      return await action();
    } catch (reason) {
      toast.error(errorMessage(reason, failure));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const change = async (action: () => Promise<BoardLeague>, failure: string) => {
    const next = await run(action, failure);
    if (next) queryClient.setQueryData(queryKeys.tracker(id), next);
    return next;
  };

  const changeMatch = async (action: () => Promise<BoardMatch>, failure: string) => {
    const next = await run(action, failure);
    if (next) {
      queryClient.setQueryData(queryKeys.boardMatch(id, next.id), next);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tracker(id), exact: true });
    }
    return next;
  };

  /** Tras cambiar partidas, la Mesa, el ranking y el historial se vuelven a pedir. */
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.tracker(id) });

  return { id, query, league: query.data, busy, run, change, changeMatch, refresh };
}
