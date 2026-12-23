import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import { isApiError } from '../services/apiError';
import { leagueHintOf, rememberLeagueHint, type LeagueNeeds } from '../services/leagueKindHint';
import {
  featuredGroupQuery,
  leaderboardQuery,
  leaguePredictionsQuery,
  myGroupsQuery,
} from '../services/queries';
import { queryKeys } from '../services/queryKeys';
import { useAppStore } from '../store/useAppStore';
import {
  activeGroupQuery,
  hasPredictionRanking,
  useLeagueMatches,
  useLeagueRanking,
  useLeagueState,
  useMatchRadar,
} from './leagueData';
import { useLeagueDataWanted, useMatchesWanted } from './leagueDataRoute';
import { MATCH_KINDS } from './leagueKind';
import { forgetLeague, isLeaving, pickMostRecentLeague } from './leagueFallback';
import { safeLocal } from '../services/safeStorage';

/**
 * Pide los partidos, el marcador en directo y el ranking de la liga activa desde el arranque, sin
 * esperar a que cargue la pantalla que los enseña. No pinta nada: así solo se repinta quien los usa.
 */
export function LeagueDataLoader() {
  useLeagueMatches(useMatchesWanted());
  useMatchRadar();
  useLeagueRanking();
  return null;
}

/**
 * Efectos de la liga activa. Van una sola vez en `AppProvider`: dentro de los hooks de datos se
 * repetían en cada componente que los usaba.
 */
export function useLeagueDataEffects() {
  const queryClient = useQueryClient();
  const {
    activeGroupId,
    storeCompetitionId,
    setActiveCompetitionId,
    isDemoMode,
    changeGroup,
    isAuthenticated,
    choosingLeague,
  } = useAppStore(
    useShallow((s) => ({
      activeGroupId: s.activeGroupId,
      storeCompetitionId: s.activeCompetitionId,
      setActiveCompetitionId: s.setActiveCompetitionId,
      isDemoMode: s.isDemoMode,
      changeGroup: s.changeGroup,
      isAuthenticated: s.isAuthenticated,
      choosingLeague: s.choosingLeague,
    })),
  );
  const wanted = useLeagueDataWanted();
  const { groupInfo, leagueKind } = useLeagueState();
  const { data: myGroups, dataUpdatedAt: myGroupsUpdatedAt } = useQuery(
    myGroupsQuery(isAuthenticated),
  );

  // La clase de la liga activa se guarda como pista para el próximo arranque (`screenWarmup`): con
  // ella empieza a pedir la pantalla antes de que llegue la liga. Cada vez que llega la real, la corrige.
  const officialCompetitionId = groupInfo?.customCompetition
    ? null
    : (groupInfo?.competitionId ?? null);
  const hasRanking = hasPredictionRanking(activeGroupId, groupInfo);
  const multiCompetition = Boolean(groupInfo?.multiCompetition);
  const hasTeamsTable = (leagueKind === 'matchday' || leagueKind === 'season') && !multiCompetition;
  const hasOwnRound =
    MATCH_KINDS[leagueKind] && (groupInfo?.matchSelection === 'CUSTOM' || multiCompetition);
  useEffect(() => {
    const hint = leagueHintOf(leagueKind);
    if (isDemoMode || !activeGroupId || !hint) return;
    const needs: LeagueNeeds | undefined =
      hint === 'other'
        ? {
            competitionId: officialCompetitionId,
            ranking: hasRanking,
            matchdays: MATCH_KINDS[leagueKind],
            standings: hasTeamsTable,
            ownRound: hasOwnRound,
          }
        : undefined;
    rememberLeagueHint(activeGroupId, hint, needs);
  }, [
    leagueKind,
    activeGroupId,
    isDemoMode,
    officialCompetitionId,
    hasRanking,
    hasTeamsTable,
    hasOwnRound,
  ]);

  // La competición de la liga activa se guarda para el próximo arranque.
  useEffect(() => {
    if (groupInfo?.competitionId != null && groupInfo.competitionId !== storeCompetitionId) {
      setActiveCompetitionId(groupInfo.competitionId);
    }
  }, [groupInfo?.competitionId, storeCompetitionId, setActiveCompetitionId]);

  // Un 403 o 404 en la liga activa (p. ej. tras una expulsión o si la han borrado) refresca la lista
  // de ligas; si ya no está, el efecto de abajo abre otra. El ranking se pide en todas las
  // pantallas; los pronósticos, solo en las que los usan.
  const { error: predictionsError } = useQuery({
    ...leaguePredictionsQuery(activeGroupId),
    enabled: false,
  });
  const { error: leaderboardError } = useQuery({
    ...leaderboardQuery(activeGroupId),
    enabled: wanted && hasPredictionRanking(activeGroupId, groupInfo),
  });
  // Solo mira el error de la consulta de la liga, pero lleva su lectura: si esta consulta se crea
  // antes que la que la pide, una invalidación la relanzaría sin saber cómo leerla.
  const { error: groupError } = useQuery({ ...activeGroupQuery(activeGroupId), enabled: false });
  const forbiddenError = [groupError, predictionsError, leaderboardError].find(
    (error) => isApiError(error, 403) || isApiError(error, 404) || isApiError(error, 410),
  );
  useEffect(() => {
    if (!isDemoMode && forbiddenError && activeGroupId) {
      console.warn('No se pudieron cargar los datos de la liga activa', {
        activeGroupId,
        message: forbiddenError.message,
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
    }
  }, [forbiddenError, activeGroupId, queryClient, isDemoMode]);

  // Cuándo se eligió la liga activa: una lista de ligas anterior aún no la incluye (recién creada).
  const selectedAt = useRef({ groupId: activeGroupId, at: 0 });
  useEffect(() => {
    if (selectedAt.current.groupId !== activeGroupId)
      selectedAt.current = { groupId: activeGroupId, at: Date.now() };
  }, [activeGroupId]);

  // La liga abandonada se olvida cuando las pantallas ya piden la nueva: antes, sus consultas
  // aún montadas la volverían a guardar.
  const leftGroupId = useRef<string | null>(null);
  useEffect(() => {
    const left = leftGroupId.current;
    if (!left || left === activeGroupId) return;
    leftGroupId.current = null;
    forgetLeague(queryClient, left);
  }, [activeGroupId, queryClient]);

  // La liga activa ya no es del usuario (se ha salido, la han borrado o le han quitado el acceso) o
  // no hay ninguna elegida teniendo ligas: se abre la más reciente sin recargar y se olvida la
  // anterior. Sin ligas queda vacía y cada pantalla lo explica. Al arrancar elige AppProvider.
  useEffect(() => {
    if (isDemoMode || !isAuthenticated || choosingLeague || !Array.isArray(myGroups)) return;
    if (safeLocal.getItem('pendingJoinCode')) return;
    if (activeGroupId && myGroups.some((g) => String(g.id) === activeGroupId)) return;
    if (!activeGroupId && myGroups.length === 0) return;
    if (activeGroupId && myGroupsUpdatedAt < selectedAt.current.at) {
      // Lista anterior a la elección (p. ej. una liga recién creada): se confirma con el servidor.
      void queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
      return;
    }
    const left = activeGroupId;
    // Si la salida aún espera al servidor no se olvida nada: lo hará al confirmarse y, si falla, la liga vuelve.
    leftGroupId.current = left && !isLeaving(left) ? left : null;
    changeGroup(pickMostRecentLeague(myGroups.filter((g) => String(g.id) !== left)));
  }, [
    activeGroupId,
    myGroups,
    myGroupsUpdatedAt,
    isAuthenticated,
    isDemoMode,
    choosingLeague,
    changeGroup,
    queryClient,
  ]);

  // La demo sin liga elegida abre la liga pública destacada.
  const needsFeaturedGroup = isDemoMode && !activeGroupId;
  const { data: featuredGroup } = useQuery({
    ...featuredGroupQuery(),
    enabled: needsFeaturedGroup,
  });
  useEffect(() => {
    if (needsFeaturedGroup && featuredGroup?.id != null) changeGroup(featuredGroup.id);
  }, [needsFeaturedGroup, featuredGroup, changeGroup]);
}
