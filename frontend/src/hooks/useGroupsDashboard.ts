import { tournamentKey } from '../services/endpoints/organizedTournaments';
import toast from 'react-hot-toast';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  joinGroup,
  fetchGroup,
  leaveGroup,
  updateGroup,
  deleteGroup,
  repeatGroup,
  uploadGroupImage,
  deleteGroupImage,
} from '../services/api';
import { useSession } from '../context/leagueData';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../services/queryKeys';
import { myGroupsQuery, myLeagueSummariesQuery } from '../services/queries';
import type { Group, LeagueSummary } from '../types/api';
import { errorMessage } from '../utils/errors';
import { isApiError } from '../services/apiError';
import { useAppStore } from '../store/useAppStore';
import {
  dropFromMyGroups,
  forgetLeague,
  markLeaving,
  unmarkLeaving,
} from '../context/leagueFallback';
import { applyOptimistic, togetherOptimistic } from '../services/optimistic';
import type { BoardSummary } from '../services/endpoints/board';
import { confirmAction } from '../utils/confirmAction';
import { isMatchBasedFormat } from '../utils/poolFormat';
import { copyWithToast, joinLink, shareJoinLinkOnWhatsApp } from '../utils/leagueInvite';
import { isScoreboardLeague } from '../utils/scoreboardLeague';

type GroupId = number | string;

const KNOWN_GROUPS_KEY = 'knownGroups';

/** Ligas abiertas en este dispositivo sin sesión. Un valor corrupto cuenta como lista vacía. */
export const readKnownGroups = (): string[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(KNOWN_GROUPS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const writeKnownGroups = (ids: string[]) => {
  try {
    localStorage.setItem(KNOWN_GROUPS_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
};

const rememberKnownGroup = (groupId: GroupId) => {
  const ids = readKnownGroups();
  if (!ids.includes(groupId.toString())) writeKnownGroups([...ids, groupId.toString()]);
};

const forgetKnownGroups = (groupIds: GroupId[]) => {
  const drop = groupIds.map(String);
  writeKnownGroups(readKnownGroups().filter((id) => !drop.includes(id)));
};

export function useGroupsDashboard() {
  const queryClient = useQueryClient();
  const { changeGroup, userName, userId, activeGroupId, isAuthenticated } = useSession();

  // La lista sale directamente de la consulta compartida: si falla, se muestra el error y la
  // caché no se toca (antes se guardaba [] y la app creía que el usuario no tenía ligas).
  const {
    data: myGroups,
    isPending: myGroupsPending,
    isError: myGroupsFailed,
    error: myGroupsError,
    refetch: refetchMyGroups,
  } = useQuery(myGroupsQuery(isAuthenticated));
  const { data: summaryList, isLoading: summariesLoading } = useQuery(
    myLeagueSummariesQuery(isAuthenticated),
  );
  const summaries = useMemo(
    () => new Map<number, LeagueSummary>((summaryList ?? []).map((s) => [s.groupId, s])),
    [summaryList],
  );
  const [extraGroups, setExtraGroups] = useState<Group[]>([]);
  const groups = useMemo(() => [...(myGroups ?? []), ...extraGroups], [myGroups, extraGroups]);
  const loading = Boolean(userName) && myGroupsPending;
  const groupsError = myGroupsFailed
    ? errorMessage(myGroupsError, 'No se han podido cargar tus ligas.')
    : '';

  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  // Lo que falló al unirse con código, aparte: marca el campo (sacudida de O8) y se va con otro código.
  const [joinError, setJoinError] = useState('');
  const clearJoinError = useCallback(() => setJoinError(''), []);
  const [visibleCodes, setVisibleCodes] = useState(new Set<GroupId>());

  const navigate = useNavigate();

  // Sin sesión, las ligas conocidas en este dispositivo se piden una a una (máximo 3).
  useEffect(() => {
    if (isAuthenticated || !userName || !myGroups) return;
    const missingIds = readKnownGroups()
      .filter((id) => !myGroups.some((g) => g.id.toString() === id))
      .slice(0, 3);
    if (missingIds.length === 0) return;
    let cancelled = false;
    const invalidIds: string[] = [];
    Promise.all(
      missingIds.map((id) =>
        fetchGroup(id).catch((error: unknown) => {
          if (isApiError(error, 404) || isApiError(error, 410)) invalidIds.push(id);
          return null;
        }),
      ),
    ).then((extra) => {
      if (cancelled) return;
      if (invalidIds.length > 0) forgetKnownGroups(invalidIds);
      setExtraGroups(extra.filter((g): g is Group => g != null));
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, userName, myGroups]);

  // Con una sola liga, esa es la activa.
  useEffect(() => {
    if (groups.length !== 1) return;
    const onlyGroupId = groups[0].id.toString();
    if (activeGroupId !== onlyGroupId) changeGroup(onlyGroupId);
  }, [groups, activeGroupId, changeGroup]);

  /** Vuelve a pedir la lista de ligas y los detalles de cada una tras un cambio. */
  const refreshGroups = useCallback(async () => {
    setError('');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.trackers() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.group() }),
    ]);
  }, [queryClient]);

  const retryGroups = useCallback(() => {
    refetchMyGroups();
  }, [refetchMyGroups]);

  const handleShareWhatsApp = (group: Pick<Group, 'joinCode'> | null | undefined) => {
    if (group?.joinCode) shareJoinLinkOnWhatsApp(group.joinCode);
  };

  /** Guarda nombre y reglas en una sola petición para evitar estados parciales. */
  const handleSaveGroupConfig = async (groupId: GroupId, name?: string, rules?: string) => {
    try {
      await updateGroup(groupId, name?.trim(), rules);
      void queryClient.invalidateQueries({ queryKey: tournamentKey(String(groupId), false) });
      refreshGroups();
      return true;
    } catch (e) {
      setError(errorMessage(e, 'No se pudieron guardar los cambios'));
      return false;
    }
  };

  /** Sube la imagen de la liga. Devuelve la nueva URL; lanza Error con mensaje si falla. */
  const handleUploadGroupImage = async (groupId: GroupId, blob: Blob) => {
    const res = await uploadGroupImage(groupId, blob);
    await refreshGroups();
    toast.success('Imagen de la liga actualizada');
    return res.imageUrl || null;
  };

  const handleRemoveGroupImage = async (groupId: GroupId) => {
    await deleteGroupImage(groupId);
    await refreshGroups();
    toast.success('Imagen de la liga eliminada');
  };

  /**
   * Elimina una liga. `skipConfirm` se usa cuando la confirmación ya se pidió
   * dentro de la interfaz (por ejemplo, escribiendo el nombre de la liga).
   */
  const handleDeleteGroup = async (
    groupId: GroupId,
    groupName: string,
    { skipConfirm = false } = {},
  ) => {
    if (
      !skipConfirm &&
      !(await confirmAction({
        title: `¿Eliminar «${groupName}»?`,
        message: 'Se borrarán todas sus predicciones y no se puede deshacer.',
        confirmLabel: 'Eliminar liga',
      }))
    )
      return false;

    try {
      await deleteGroup(groupId);
      queryClient.removeQueries({ queryKey: tournamentKey(String(groupId), false) });
      forgetKnownGroups([groupId]);
      // Fuera de la lista ya: si era la activa, se abre sola la más reciente (useLeagueDataEffects).
      dropFromMyGroups(queryClient, groupId);
      if (useAppStore.getState().activeGroupId !== groupId.toString())
        forgetLeague(queryClient, groupId);

      refreshGroups();
      toast.success(`La liga «${groupName}» ha sido eliminada.`);
      return true;
    } catch (e) {
      setError(errorMessage(e, 'No se pudo eliminar la liga'));
      return false;
    }
  };

  /** Crea la liga de la temporada nueva con los mismos miembros y ajustes, y la deja como activa. */
  const handleRepeatGroup = async (group: Group) => {
    if (
      !(await confirmAction({
        title: `¿Repetir «${group.name}»?`,
        message: `Se creará otra liga para la temporada ${group.nextSeason ?? 'nueva'} con los mismos miembros y ajustes. Los puntos empiezan de cero y esta se queda con su clasificación final.`,
        confirmLabel: 'Repetir liga',
        tone: 'neutral',
      }))
    )
      return;
    try {
      const repeated = await repeatGroup(group.id);
      rememberKnownGroup(repeated.id);
      const groupId = repeated.id.toString();
      queryClient.setQueryData(queryKeys.group(groupId), repeated);
      await refreshGroups();
      changeGroup(groupId);
      toast.success(
        `«${repeated.name}» ya tiene su liga de la temporada ${repeated.season ?? 'nueva'}.`,
      );
    } catch (e) {
      const message = errorMessage(e, 'No se pudo repetir la liga');
      setError(message);
      toast.error(message);
    }
  };

  const handleJoin = async (e?: { preventDefault?: () => void }) => {
    e?.preventDefault?.();
    if (!joinCode.trim()) {
      setJoinError('Escribe el código de la liga.');
      return;
    }
    setJoinError('');
    try {
      const group = await joinGroup(joinCode);

      rememberKnownGroup(group.id);

      const groupId = group.id.toString();
      // El alta afecta al listado de miembros y al ranking de esta liga: se ponen al día por detrás.
      void queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(groupId) });
      // Para entrar hacen falta la liga y su sitio en «Mis ligas»: se piden a la vez.
      const [fullGroup] = await Promise.all([
        fetchGroup(groupId).catch(() => group),
        queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.trackers() }),
      ]);
      queryClient.setQueryData(queryKeys.group(groupId), fullGroup);
      setJoinCode('');
      if (fullGroup.kind !== 'TOURNAMENT') changeGroup(groupId);
      setError('');
      toast.success(`¡Te has unido a «${fullGroup.name || group.name}»!`);
      // La portada adapta automáticamente el contenido al formato de esta liga.
      navigate(fullGroup.kind === 'TOURNAMENT' ? `/torneos/${groupId}` : '/', { replace: true });
    } catch (e) {
      setJoinError(errorMessage(e, 'No se pudo unir a la liga'));
    }
  };

  const handleEnterGroup = (groupId: GroupId) => {
    const g = groups.find((item) => item.id.toString() === groupId.toString());
    if (g?.kind === 'TOURNAMENT') {
      navigate(`/torneos/${groupId}`);
      return;
    }
    changeGroup(groupId.toString());
    if (g && !isScoreboardLeague(g) && g.kind !== 'POKER' && isMatchBasedFormat(g.poolFormat)) {
      navigate('/jornadas');
    } else {
      navigate('/');
    }
  };

  // Salidas pedidas y aún sin respuesta: un segundo toque no vuelve a pedir ni a enviar nada.
  const leaving = useRef(new Set<string>());

  const handleLeaveGroup = async (groupId: GroupId, groupName: string) => {
    const id = String(groupId);
    if (leaving.current.has(id)) return;
    const group = groups.find((item) => String(item.id) === id);
    if (
      !(await confirmAction({
        title: `¿Salir de «${groupName}»?`,
        message:
          group?.kind === 'POKER'
            ? 'Dejarás tu plaza en los torneos sin empezar. Puedes volver a entrar con el enlace de invitación.'
            : group?.kind === 'TOURNAMENT' || group?.kind === 'SCOREBOARD'
              ? 'Puedes volver a entrar con el enlace de invitación.'
              : 'Perderás tus predicciones en esta liga.',
        confirmLabel: 'Salir de la liga',
      }))
    )
      return;
    if (leaving.current.has(id)) return;
    leaving.current.add(id);
    const wasActive = useAppStore.getState().activeGroupId === id;
    // La liga sale ya de la lista y, si era la activa, se abre sola la más reciente (useLeagueDataEffects).
    // Hasta que el servidor conteste no se olvida nada de ella: si falla, vuelve tal cual y se reactiva.
    markLeaving(id);
    // Cambios de liga activa mientras se espera: el primero es el que hace la app sola al salir de la
    // activa; si hay más, ya los ha elegido el usuario y un fallo no los pisa.
    const switches: (string | null)[] = [];
    const stopWatching = useAppStore.subscribe((state, previous) => {
      if (state.activeGroupId !== previous.activeGroupId) switches.push(state.activeGroupId);
    });
    const change = togetherOptimistic([
      await applyOptimistic<Group[]>(queryClient, {
        queryKey: queryKeys.myGroups(true),
        update: (current) => current.filter((item) => String(item.id) !== id),
      }),
      await applyOptimistic<BoardSummary[]>(queryClient, {
        queryKey: queryKeys.trackers(),
        update: (current) => current.filter((item) => String(item.id) !== id),
      }),
    ]);
    try {
      await leaveGroup(groupId);
      queryClient.removeQueries({ queryKey: tournamentKey(id, false) });
      forgetKnownGroups([groupId]);
      dropFromMyGroups(queryClient, groupId);
      change.release();
      if (useAppStore.getState().activeGroupId !== id) forgetLeague(queryClient, groupId);

      refreshGroups();
      toast.success(`Has abandonado la liga «${groupName}».`);
    } catch (e) {
      change.rollback();
      // Si la app abrió otra liga por la salida y el usuario no ha elegido otra, vuelve a la de antes.
      if (
        wasActive &&
        switches.length === 1 &&
        useAppStore.getState().activeGroupId === switches[0]
      ) {
        changeGroup(id);
      }
      const message = errorMessage(e, 'No se pudo salir de la liga');
      setError(message);
      toast.error(message);
    } finally {
      stopWatching();
      unmarkLeaving(id);
      leaving.current.delete(id);
    }
  };

  const toggleCodeVisibility = (groupId: GroupId) => {
    setVisibleCodes((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(groupId)) {
        newSet.delete(groupId);
      } else {
        newSet.add(groupId);
      }
      return newSet;
    });
  };

  // Devuelven si han copiado, para que el botón enseñe «Copiado» (O9).
  const handleCopyCode = async (code: string | null) =>
    code ? copyWithToast(code, `Código "${code}" copiado al portapapeles`) : false;

  const handleCopyLink = async (code: string | null) =>
    code ? copyWithToast(joinLink(code), 'Enlace de invitación copiado al portapapeles') : false;

  return {
    summaries,
    summariesLoading,
    groups,
    loading,
    error: joinError || error,
    joinFailed: joinError !== '',
    clearJoinError,
    groupsError,
    retryGroups,
    joinCode,
    setJoinCode,
    visibleCodes,
    toggleCodeVisibility,
    handleJoin,
    handleSaveGroupConfig,
    handleUploadGroupImage,
    handleRemoveGroupImage,
    handleDeleteGroup,
    handleRepeatGroup,
    handleEnterGroup,
    handleLeaveGroup,
    handleCopyCode,
    handleCopyLink,
    handleShareWhatsApp,
    userName,
    userId,
    isAuthenticated,
    activeGroupId,
    navigate,
  };
}

export type GroupsDashboardState = ReturnType<typeof useGroupsDashboard>;
