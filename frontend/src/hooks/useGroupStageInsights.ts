import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  useActiveLeague,
  useLeagueRanking,
  usePredictionViewer,
  useSession,
  useTournamentData,
} from '../context/leagueData';
import { leaguePredictionsQuery, tournamentOfficialBracketQuery } from '../services/queries';
import { closedSince, untilNextLook } from './useCustomLock';
import { groupStageTournament, toGroupStageEntries } from '../utils/groupStageBracket';

/**
 * Datos de Más elegidos y del Buscador en un torneo con fase de grupos (el Mundial): las
 * predicciones de la liga leídas como un cuadro genérico y el torneo real para compararlas. Tiene
 * la misma forma que `useKnockoutInsights`, más lo propio de la fase de grupos.
 */
export function useGroupStageInsights() {
  const { activeGroupId } = useSession();
  const { setViewerPredictionId } = usePredictionViewer();
  const {
    activeGroupName,
    activeGroupPoolFormat,
    activeGroupPichichi,
    activeGroupLockDate,
    activeGroupIsLocked,
  } = useActiveLeague();
  const { leaderboardData } = useLeagueRanking();
  const { groupStandings, tournamentId } = useTournamentData();
  const hasLeague = Boolean(activeGroupId);
  const knockoutsOnly = activeGroupPoolFormat === 'KNOCKOUTS_ONLY';

  // Al llegar el cierre se vuelven a pedir: hasta entonces no traen lo de los demás.
  const predictions = useQuery({
    ...leaguePredictionsQuery(activeGroupId),
    staleTime: ({ state }) => (closedSince(activeGroupLockDate, state.dataUpdatedAt) ? 0 : 300_000),
    refetchInterval: ({ state }) =>
      activeGroupLockDate && state.data?.some((prediction) => prediction.data == null)
        ? untilNextLook(activeGroupLockDate)
        : false,
  });
  const official = useQuery(tournamentOfficialBracketQuery(tournamentId));

  // Antes del cierre solo llega entera la predicción propia: con eso no hay nada que comparar.
  const hidden = (predictions.data ?? []).some((prediction) => prediction.data == null);
  const entries = useMemo(
    () => (hidden ? [] : toGroupStageEntries(predictions.data ?? [], knockoutsOnly)),
    [hidden, predictions.data, knockoutsOnly],
  );
  const tournament = useMemo(
    () => groupStageTournament(official.data, groupStandings, knockoutsOnly),
    [official.data, groupStandings, knockoutsOnly],
  );

  // Las predicciones no traen la foto; la clasificación de la liga sí.
  const avatarByUserId = useMemo(() => {
    const map = new Map<number, string>();
    for (const row of leaderboardData) {
      if (row.userId !== null && row.avatarUrl) map.set(row.userId, row.avatarUrl);
    }
    return map;
  }, [leaderboardData]);

  return {
    entries,
    field: tournament.field,
    tournament,
    officialBracket: official.data,
    /** Predicciones enviadas, se vean ya o no. */
    sentCount: predictions.data?.length ?? 0,
    nobodySent: activeGroupIsLocked && predictions.data?.length === 0,
    nextLockAt: activeGroupIsLocked ? null : activeGroupLockDate,
    loading: hasLeague && (predictions.isPending || official.isPending),
    error: predictions.isLoadingError,
    retry: predictions.refetch,
    hasLeague,
    groupId: activeGroupId,
    leagueName: activeGroupName,
    knockoutsOnly,
    pichichi: activeGroupPichichi,
    avatarByUserId,
    openPrediction: setViewerPredictionId,
  };
}
