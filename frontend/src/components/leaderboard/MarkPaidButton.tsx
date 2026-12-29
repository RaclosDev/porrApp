import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { toggleGroupMemberPayment } from '../../services/api';
import { queryKeys } from '../../services/queryKeys';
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
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(groupId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) }),
    ]);
  // `isPending` tarda un repintado y el segundo toque puede llegar antes. No se suelta hasta tener el
  // ranking nuevo: mientras tanto la etiqueta sigue ahí.
  const sent = useRef(false);
  // Un toque de más en el móvil sale caro cuando hay dinero por medio: el aviso deja deshacerlo.
  const markPaid = useMutation({
    mutationFn: () => toggleGroupMemberPayment(groupId, userId, 'PAID'),
    onSuccess: () => {
      listUndoToast(
        `${name} figura como pagado`,
        async () => {
          await toggleGroupMemberPayment(groupId, userId, 'PENDING');
          void refresh();
        },
        `paid-${userId}`,
        `${name} vuelve a estar sin pagar`,
      );
      return refresh();
    },
    onError: (reason) => toast.error(errorMessage(reason, 'No se pudo marcar el pago')),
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
