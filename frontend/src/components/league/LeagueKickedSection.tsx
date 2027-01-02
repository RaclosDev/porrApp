import { UserX } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { allowMemberBack, fetchKickedMembers } from '../../services/api';
import type { KickedMember } from '../../types/api';
import { applyOptimistic } from '../../services/optimistic';
import { queryKeys } from '../../services/queryKeys';
import { errorMessage } from '../../utils/errors';
import { UserAvatar } from '../Avatar';

/** Expulsados de la liga, que no pueden volver a entrar con el código. Solo para quien la administra. */
export default function LeagueKickedSection({ leagueId }: { leagueId: number }) {
  const client = useQueryClient();
  const queryKey = queryKeys.kickedMembers(leagueId);
  const { data: kicked = [] } = useQuery({
    queryKey,
    queryFn: () => fetchKickedMembers(leagueId),
  });
  const allow = useMutation({
    mutationFn: ({ userId }: KickedMember) => allowMemberBack(leagueId, userId),
    // Sale de la lista al toque; si el servidor lo rechaza, vuelve.
    onMutate: ({ userId }) =>
      applyOptimistic<KickedMember[]>(client, {
        queryKey,
        update: (current) => current?.filter((member) => member.userId !== userId),
      }),
    onSuccess: (_data, { participantName }, change) => {
      change.release();
      toast.success(`${participantName} ya puede entrar con el código`);
    },
    onError: (error, _member, change) => {
      change?.rollback();
      toast.error(errorMessage(error, 'No se ha podido dejar que vuelva'));
    },
  });

  if (kicked.length === 0) return null;
  return (
    <section className="league-admin-card" aria-labelledby="league-kicked-title">
      <div className="league-admin-card-head">
        <h3 id="league-kicked-title">
          <UserX size={14} aria-hidden="true" />
          Expulsados ({kicked.length})
        </h3>
      </div>
      <div className="league-admin-member-list">
        {kicked.map((member) => (
          <article key={member.userId} className="league-admin-member">
            <div className="league-admin-member-main">
              <UserAvatar
                url={member.avatarUrl}
                userId={member.userId}
                name={member.participantName}
                size={38}
              />
              <div className="league-admin-member-info">
                <div className="league-admin-member-name">
                  <span>{member.participantName}</span>
                </div>
              </div>
            </div>
            <div className="league-admin-member-side">
              <button
                type="button"
                className="league-admin-mini-btn"
                aria-label={`Dejar volver a ${member.participantName}`}
                onClick={() => allow.mutate(member)}
              >
                Dejar volver
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
