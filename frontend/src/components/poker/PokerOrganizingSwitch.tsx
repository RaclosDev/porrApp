import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchPokerLeague, setPokerOrganizing } from '../../services/endpoints/poker';
import { queryKeys } from '../../services/queryKeys';
import { errorMessage } from '../../utils/errors';

/**
 * Quién prepara los torneos de una liga de póker: solo la administración y los organizadores, o
 * cualquier miembro. Va en Administrar, junto a los permisos de cada miembro.
 */
export default function PokerOrganizingSwitch({ leagueId }: { leagueId: number | string }) {
  const client = useQueryClient();
  const key = queryKeys.poker(leagueId);
  const { data: league } = useQuery({
    queryKey: key,
    queryFn: () => fetchPokerLeague(String(leagueId)),
  });
  const mutation = useMutation({
    mutationFn: (everyone: boolean) => setPokerOrganizing(Number(leagueId), everyone),
    onSuccess: (data) => client.setQueryData(key, data),
    onError: (reason) => toast.error(errorMessage(reason, 'No se pudo guardar el cambio.')),
  });
  if (!league) return null;
  const everyone = Boolean(league.everyoneOrganizes);

  return (
    <section className="league-admin-card">
      <label className="league-admin-fee-toggle">
        <span>
          <strong>Todos organizan</strong>
          <small>
            {everyone
              ? 'Cualquier miembro prepara, edita y dirige los torneos.'
              : 'Solo la administración y quien organiza preparan los torneos.'}
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={everyone}
          disabled={mutation.isPending}
          onChange={(event) => mutation.mutate(event.target.checked)}
        />
      </label>
    </section>
  );
}
