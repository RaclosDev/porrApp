import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { toggleGroupMemberPayment } from '../../services/api';
import { queryKeys } from '../../services/queryKeys';
import { errorMessage } from '../../utils/errors';

interface Props {
  groupId: number | string;
  userId: number;
  name: string;
}

/** Etiqueta «Sin pagar» que quien administra pulsa para apuntar el pago sin salir del ranking. */
export default function MarkPaidButton({ groupId, userId, name }: Props) {
  const queryClient = useQueryClient();
  const markPaid = useMutation({
    mutationFn: () => toggleGroupMemberPayment(groupId, userId, 'PAID'),
    onSuccess: () => {
      toast.success(`${name} figura como pagado`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(groupId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) });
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
