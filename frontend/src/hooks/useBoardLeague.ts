import { useRef, useState } from 'react';
import { hashKey, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { type BoardLeague, type BoardMatch } from '../services/endpoints/board';
import { boardLeagueQuery } from '../services/leagueScreenQueries';
import { applyOptimistic } from '../services/optimistic';
import { queryKeys } from '../services/queryKeys';
import { useLivePollInterval } from '../services/socketStatus';
import { errorMessage } from '../utils/errors';

/**
 * Una liga de juegos de mesa, compartida por Mesa, Partida, Ranking, Historial y Liga. `change`
 * ejecuta un cambio que devuelve la liga y la deja como la visible; `changeMatch`, uno que devuelve
 * una partida, que se guarda en su hoja y refresca la Mesa. `runOptimistic` y `changeOptimistic` pintan
 * antes de que conteste el servidor lo que el cambio va a dejar; si lo rechaza, la pantalla vuelve a
 * como estaba y se avisa.
 */
export function useBoardLeague(leagueId: string | null) {
  const id = leagueId ?? '';
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    ...boardLeagueQuery(id),
    enabled: id !== '',
    // Los cambios de los demás llegan por el WebSocket; esto es la red de seguridad.
    refetchInterval: useLivePollInterval(),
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

  const change = async (action: () => Promise<BoardLeague | null>, failure: string) => {
    const next = await run(action, failure);
    if (next) queryClient.setQueryData(queryKeys.tracker(id), next);
    return next;
  };

  const sending = useRef(false);

  /**
   * Como `run`, pero antes de enviar pinta en la liga lo que `update` calcula. Si el servidor rechaza el
   * cambio (un 409 incluido), la liga vuelve a lo que tenía, se vuelve a pedir y se avisa. Un segundo
   * toque mientras el primero sigue en vuelo no envía nada. `commit` guarda la respuesta antes de dejar
   * de proteger lo pintado.
   */
  const runOptimistic = async <T>(
    action: () => Promise<T>,
    failure: string,
    update: (league: BoardLeague) => BoardLeague,
    commit?: (result: T) => void,
  ): Promise<T | null> => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    const change = await applyOptimistic<BoardLeague>(queryClient, {
      queryKey: queryKeys.tracker(id),
      update,
    });
    try {
      const result = await action();
      commit?.(result);
      change.release();
      return result;
    } catch (reason) {
      change.rollback();
      toast.error(errorMessage(reason, failure));
      return null;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  /** `runOptimistic` para un cambio que devuelve la liga: la respuesta pasa a ser la liga visible. */
  const changeOptimistic = (
    action: () => Promise<BoardLeague>,
    failure: string,
    update: (league: BoardLeague) => BoardLeague,
  ) =>
    runOptimistic(action, failure, update, (next) =>
      queryClient.setQueryData(queryKeys.tracker(id), next),
    );

  const changeMatch = async (action: () => Promise<BoardMatch | null>, failure: string) => {
    const next = await run(action, failure);
    if (next) {
      const sheet = queryKeys.boardMatch(id, next.id);
      queryClient.setQueryData(sheet, next);
      // El torneo, el ranking y el historial quedan viejos: se piden al volver a ellos, no ahora.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.tracker(id),
        predicate: (cached) => hashKey(cached.queryKey) !== hashKey(sheet),
        refetchType: 'none',
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tracker(id), exact: true });
    }
    return next;
  };

  /** Tras cambiar partidas, la Mesa, el ranking y el historial se vuelven a pedir. */
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.tracker(id) });

  return {
    id,
    query,
    league: query.data,
    busy,
    run,
    change,
    runOptimistic,
    changeOptimistic,
    changeMatch,
    refresh,
  };
}
