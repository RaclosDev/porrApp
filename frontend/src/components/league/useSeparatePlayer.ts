import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchPokerLeague,
  separatePokerPlayer,
  type PokerLeagueData,
} from '../../services/endpoints/poker';
import { queryKeys } from '../../services/queryKeys';
import { confirmAction } from '../../utils/confirmAction';
import { errorMessage } from '../../utils/errors';

/** Separa a un jugador de póker de la cuenta que dijo ser él, tras confirmarlo: vuelve a ser un invitado. */
export function useSeparatePlayer(leagueId: number, enabled = true) {
  const client = useQueryClient();
  const asking = useRef(false);
  const key = queryKeys.poker(leagueId);
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => fetchPokerLeague(String(leagueId)),
    enabled,
  });
  const mutation = useMutation<PokerLeagueData, Error, number>({
    mutationFn: async (userId) => {
      // El jugador de esa cuenta puede haber cambiado desde que se abrió la hoja.
      const league = await fetchPokerLeague(String(leagueId));
      const player = league.players.find((candidate) => candidate.userId === userId);
      return player ? separatePokerPlayer(leagueId, player.id) : league;
    },
    networkMode: 'always',
    onSuccess: (league) => {
      client.setQueryData(key, league);
      void client.invalidateQueries({ queryKey: queryKeys.pokerHistory(leagueId) });
      toast.success('Separado. Se le volverá a preguntar quién es');
    },
    onError: (reason) => {
      toast.error(errorMessage(reason, 'No se ha podido separar al jugador'));
      void client.invalidateQueries({ queryKey: key, exact: true });
    },
  });
  async function separate(userId: number, name: string) {
    if (asking.current || mutation.isPending) return;
    asking.current = true;
    try {
      const sure = await confirmAction({
        title: `¿Separar a ${name} de su jugador?`,
        message: `Cada uno se queda con sus torneos y a ${name} se le vuelve a preguntar quién es.`,
        confirmLabel: 'Separar',
        tone: 'neutral',
      });
      if (sure) await mutation.mutateAsync(userId).catch(() => {});
    } finally {
      asking.current = false;
    }
  }
  /** Cuentas que ya dijeron quiénes son; quien aún no ha elegido no tiene de quién separarse. */
  const separable = (data?.players ?? []).filter((player) => player.separable);
  return { separate, separating: mutation.isPending, separable };
}
