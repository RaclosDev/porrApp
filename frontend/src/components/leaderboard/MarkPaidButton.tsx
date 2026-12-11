import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { toggleGroupMemberPayment } from '../../services/api';
import { queryKeys } from '../../services/queryKeys';
import { errorMessage } from '../../utils/errors';
import { undoToast } from '../../utils/undoToast';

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
  // Un toque de más en el móvil sale caro cuando hay dinero por medio: el aviso deja deshacerlo.
  const markPaid = useMutation({
    mutationFn: () => toggleGroupMemberPayment(groupId, userId, 'PAID'),
    onSuccess: () => {
      undoToast(
        `${name} figura como pagado`,
        async () => {
          await toggleGroupMemberPayment(groupId, userId, 'PENDING');
          refresh();
        },
        { undoneMessage: `${name} vuelve a estar sin pagar` },
      );
      refresh();
    },
    onError: (reason) => toast.error(errorMessage(reason, 'No se pudo marcar el pago')),
  });
  return (
    <button
      type="button"
      className="lb-unpaid-badge lb-unpaid-action"
      aria-label={`Marcar a ${name} como pagado`}
      disabled={markPaid.isPending}
      onClick={(event) => {
        event.stopPropagation();
        markPaid.mutate();
      }}
    >
      Sin pagar
    </button>
  );
}
