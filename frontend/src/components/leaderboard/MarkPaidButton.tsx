import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { toggleGroupMemberPayment } from '../../services/api';
import { applyOptimistic, togetherOptimistic } from '../../services/optimistic';
import { queryKeys } from '../../services/queryKeys';
import type { GroupMember, PredictionSummary } from '../../types/api';
import { errorMessage } from '../../utils/errors';
import { listUndoToast } from '../../utils/listUndoToast';

interface Props {
  groupId: number | string;
  userId: number;
  name: string;
}

/** Etiqueta «Sin pagar» que quien administra pulsa para apuntar el pago sin salir del ranking. */
export default function MarkPaidButton({ groupId, userId, name }: Props) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(groupId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) });
  };
  // `isPending` tarda un repintado y el segundo toque puede llegar antes.
  const sent = useRef(false);
  // Un toque de más en el móvil sale caro cuando hay dinero por medio: el aviso deja deshacerlo.
  const markPaid = useMutation({
    mutationFn: () => toggleGroupMemberPayment(groupId, userId, 'PAID'),
    // La etiqueta se va al tocarla; si el servidor lo rechaza, vuelve.
    onMutate: async () =>
      togetherOptimistic(
        await Promise.all([
          applyOptimistic<PredictionSummary[]>(queryClient, {
            queryKey: queryKeys.leaderboard(groupId),
            update: (rows) =>
              rows.map((row) => (row.userId === userId ? { ...row, paid: true } : row)),
          }),
          applyOptimistic<GroupMember[]>(queryClient, {
            queryKey: queryKeys.groupMembers(groupId),
            update: (members) =>
              members.map((member) =>
                member.userId === userId ? { ...member, paymentStatus: 'PAID' } : member,
              ),
          }),
        ]),
      ),
    onSuccess: (_data, _variables, change) => {
      change.release();
      listUndoToast(
        `${name} figura como pagado`,
        async () => {
          await toggleGroupMemberPayment(groupId, userId, 'PENDING');
          refresh();
        },
        `paid-${userId}`,
        `${name} vuelve a estar sin pagar`,
      );
      refresh();
    },
    onError: (reason, _variables, change) => {
      change?.rollback();
      toast.error(errorMessage(reason, 'No se pudo marcar el pago'));
    },
    onSettled: () => {
      sent.current = false;
    },
  });
  return (
    <button
      type="button"
      className="lb-unpaid-badge lb-unpaid-action"
      aria-label={`Marcar a ${name} como pagado`}
      disabled={markPaid.isPending}
      onClick={(event) => {
        event.stopPropagation();
        if (sent.current) return;
        sent.current = true;
        markPaid.mutate();
      }}
    >
      Sin pagar
    </button>
  );
}
