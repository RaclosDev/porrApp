import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { regenerateGroupJoinCode } from '../../services/api';
import { queryKeys } from '../../services/queryKeys';
import { errorMessage } from '../../utils/errors';
import { joinLink } from '../../utils/leagueInvite';

interface InviteCodeOptions {
  groupId: number;
  currentJoinCode: string | null | undefined;
  onCodeRegenerated: (newCode: string) => void;
  setActionError: (message: string) => void;
}

/** Código y enlace de invitación de una liga, y regenerarlo. */
export function useInviteCode({
  groupId,
  currentJoinCode,
  onCodeRegenerated,
  setActionError,
}: InviteCodeOptions) {
  const queryClient = useQueryClient();
  const [activeCode, setActiveCode] = useState(currentJoinCode || '');
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);

  useEffect(() => {
    setActiveCode(currentJoinCode || '');
  }, [currentJoinCode]);

  const regenerateMutation = useMutation({
    mutationFn: () => regenerateGroupJoinCode(groupId),
    onMutate: () => setActionError(''),
    onSuccess: (data) => {
      setConfirmRegenerate(false);
      if (data.joinCode) {
        setActiveCode(data.joinCode);
        onCodeRegenerated?.(data.joinCode);
      }
      // El código se muestra en la tarjeta (myGroups) y en los detalles de la liga.
      queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
      queryClient.invalidateQueries({ queryKey: queryKeys.group(groupId) });
      toast.success('Código de invitación regenerado');
    },
    onError: (err) => {
      const message = errorMessage(err, 'No se pudo regenerar el código.');
      setActionError(message);
      toast.error(message);
    },
  });

  const inviteLink = joinLink(activeCode);

  return {
    activeCode,
    inviteLink,
    regenerateMutation,
    confirmRegenerate,
    setConfirmRegenerate,
  };
}
