import type { LeagueMemberRole } from '../../services/endpoints/leagues';
import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchGroupMembers,
  kickGroupMember,
  toggleGroupMemberPayment,
  transferGroupAdmin,
  setGroupMemberRole,
} from '../../services/api';
import { queryKeys } from '../../services/queryKeys';
import { applyOptimistic, type OptimisticChange } from '../../services/optimistic';
import type { GroupMember, PaymentStatus } from '../../types/api';
import { errorMessage } from '../../utils/errors';
import { foldText } from '../../utils/text';

/** Lo que dura el fundido de la fila expulsada; lo mismo que `.is-leaving` en league-members.css. */
const LEAVE_MS = 180;

/** La expulsión en curso: el fundido de la fila y, al terminar, su salida de la lista. */
interface KickHold {
  timer: number;
  change: Promise<OptimisticChange> | null;
  drop: () => Promise<OptimisticChange>;
}

export type PaymentFilter = 'ALL' | 'PAID' | 'PENDING';

/** Miembros de una liga para su administración: pagos (optimistas), expulsión, permisos y filtros. */
export function useLeagueMembersAdmin(groupId: number, setActionError: (message: string) => void) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('ALL');
  const [kickTargetId, setKickTargetId] = useState<number | null>(null);
  const [openMemberId, setOpenMemberId] = useState<number | null>(null);
  // Quien acaba de ser expulsado: su fila se desvanece un momento antes de salir de la lista.
  const [leavingId, setLeavingId] = useState<number | null>(null);

  const {
    data: members = [],
    isLoading,
    isLoadingError: error,
    refetch: retryMembers,
  } = useQuery({
    queryKey: queryKeys.groupMembers(groupId),
    queryFn: () => fetchGroupMembers(groupId),
    enabled: Boolean(groupId),
  });

  const paymentRequests = useRef(new Set<number>());
  const [pendingPaymentIds, setPendingPaymentIds] = useState<ReadonlySet<number>>(new Set());

  const paymentMutation = useMutation({
    mutationFn: ({ userId, status }: { userId: number; status: PaymentStatus }) =>
      toggleGroupMemberPayment(groupId, userId, status),
    onMutate: async ({ userId, status }) => {
      setActionError('');
      await queryClient.cancelQueries({ queryKey: queryKeys.groupMembers(groupId) });
      const previous = queryClient
        .getQueryData<GroupMember[]>(queryKeys.groupMembers(groupId))
        ?.find((member) => member.userId === userId)?.paymentStatus;
      queryClient.setQueryData(queryKeys.groupMembers(groupId), (current) =>
        Array.isArray(current)
          ? current.map((member) =>
              String(member.userId) === String(userId)
                ? { ...member, paymentStatus: status }
                : member,
            )
          : current,
      );
      return { previous };
    },
    onError: (err, { userId }, context) => {
      const previous = context?.previous;
      if (previous !== undefined) {
        queryClient.setQueryData<GroupMember[]>(queryKeys.groupMembers(groupId), (current) =>
          current?.map((member) =>
            member.userId === userId ? { ...member, paymentStatus: previous } : member,
          ),
        );
      }
      const message = errorMessage(err, 'No se pudo actualizar el estado de pago.');
      setActionError(message);
      toast.error(message);
    },
    // Sin aviso al acertar: la fila ya lo dice y taparía la siguiente, que se marca seguida.
    onSettled: (_data, _error, { userId }) => {
      paymentRequests.current.delete(userId);
      setPendingPaymentIds(new Set(paymentRequests.current));
      // Wait for the other rows before replacing optimistic values with a server snapshot.
      if (paymentRequests.current.size === 0) {
        queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(groupId) });
      }
    },
  });

  const changePayment = (userId: number, status: PaymentStatus) => {
    if (paymentRequests.current.has(userId)) return;
    paymentRequests.current.add(userId);
    setPendingPaymentIds(new Set(paymentRequests.current));
    paymentMutation.mutate({ userId, status });
  };

  // Una expulsión en vuelo no admite otra: el segundo toque llega antes de que el botón se repinte.
  const kicking = useRef(false);
  const kickMutation = useMutation({
    mutationFn: (userId: number) => kickGroupMember(groupId, userId),
    // Optimista: la fila se desvanece al toque y sale de la lista; si el servidor lo rechaza, vuelve.
    onMutate: (userId): KickHold => {
      setActionError('');
      setKickTargetId(null);
      setLeavingId(userId);
      const hold: KickHold = {
        timer: 0,
        change: null,
        drop: () => {
          window.clearTimeout(hold.timer);
          // Las demás filas se recolocan solas (useFlip).
          hold.change ??= applyOptimistic<GroupMember[]>(queryClient, {
            queryKey: queryKeys.groupMembers(groupId),
            update: (current) =>
              Array.isArray(current)
                ? current.filter((member) => String(member.userId) !== String(userId))
                : current,
          }).then((change) => {
            setLeavingId(null);
            return change;
          });
          return hold.change;
        },
      };
      hold.timer = window.setTimeout(hold.drop, LEAVE_MS);
      return hold;
    },
    onSuccess: async (_data, _userId, hold) => {
      (await hold?.drop())?.release();
      toast.success('Miembro expulsado');
      // El expulsado deja de contar en miembros, ranking, pronósticos y en la tarjeta de la liga.
      queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.kickedMembers(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard() });
      queryClient.invalidateQueries({ queryKey: queryKeys.predictions(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
      queryClient.invalidateQueries({ queryKey: queryKeys.leaguePrizes(groupId) });
    },
    onSettled: () => {
      kicking.current = false;
    },
    onError: async (err, _userId, hold) => {
      if (hold) window.clearTimeout(hold.timer);
      (await hold?.change)?.rollback();
      setLeavingId(null);
      const message = errorMessage(err, 'No se pudo expulsar al miembro.');
      setActionError(message);
      toast.error(message);
    },
  });

  const kick = {
    ...kickMutation,
    mutate: (userId: number) => {
      if (kicking.current) return;
      kicking.current = true;
      kickMutation.mutate(userId);
    },
  };

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: LeagueMemberRole }) =>
      setGroupMemberRole(groupId, userId, role),
    // Optimista (O1): el cambio de permisos es fiable y se ve al momento; si falla, vuelve atrás.
    onMutate: async ({ userId, role }) => {
      setActionError('');
      await queryClient.cancelQueries({ queryKey: queryKeys.groupMembers(groupId) });
      const previous = queryClient.getQueryData<GroupMember[]>(queryKeys.groupMembers(groupId));
      queryClient.setQueryData<GroupMember[]>(queryKeys.groupMembers(groupId), (current) =>
        Array.isArray(current)
          ? current.map((member) =>
              String(member.userId) === String(userId) ? { ...member, role } : member,
            )
          : current,
      );
      return { previous };
    },
    onSuccess: () => {
      toast.success('Permisos actualizados');

      queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.group(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.poker(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
    },
    onError: (err, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.groupMembers(groupId), context.previous);
      }
      const message = errorMessage(err, 'No se pudieron actualizar los permisos.');
      setActionError(message);
      toast.error(message);
    },
  });

  const transferMutation = useMutation({
    mutationFn: (userId: number) => transferGroupAdmin(groupId, userId),
    onMutate: () => setActionError(''),
    onSuccess: () => {
      toast.success('Has cedido la liga');
      // Ya no hay opciones que enseñar: abiertas, se quedarían con un «Atrás».
      setOpenMemberId(null);
      queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.group(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
    },
    onError: (err) => {
      const message = errorMessage(err, 'No se pudo ceder la liga.');
      setActionError(message);
      toast.error(message);
    },
  });

  const paidCount = members.filter((member) => member.paymentStatus === 'PAID').length;
  const pendingCount = members.length - paidCount;
  const paidPercent = members.length ? Math.round((paidCount / members.length) * 100) : 0;

  const visibleMembers = useMemo(() => {
    const term = foldText(search.trim());
    return members.filter((member) => {
      const matchesStatus =
        paymentFilter === 'ALL' ||
        (paymentFilter === 'PAID'
          ? member.paymentStatus === 'PAID'
          : member.paymentStatus !== 'PAID');
      const matchesSearch = !term || foldText(member.participantName || '').includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [members, paymentFilter, search]);

  // Quien ya no está en la lista (expulsado, se ha ido, no pasa el filtro) no tiene opciones abiertas:
  // si no, «Atrás» y Escape se gastarían en cerrarlas.
  if (openMemberId !== null && !visibleMembers.some(({ userId }) => userId === openMemberId))
    setOpenMemberId(null);

  return {
    members,
    isLoading,
    error,
    retryMembers,
    openMemberId,
    setOpenMemberId,
    pendingPaymentIds,
    changePayment,
    kickMutation: kick,
    kickTargetId,
    setKickTargetId,
    leavingId,
    roleMutation,
    transferMutation,
    search,
    setSearch,
    paymentFilter,
    setPaymentFilter,
    visibleMembers,
    paidCount,
    pendingCount,
    paidPercent,
  };
}
