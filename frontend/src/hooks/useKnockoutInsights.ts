import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  useActiveLeague,
  useLeagueMatches,
  useLeagueRanking,
  usePredictionViewer,
  useSession,
} from '../context/leagueData';
import { leaguePredictionsQuery } from '../services/queries';
import { fieldFromDraw, fieldFromMatches, toKnockoutEntries } from '../utils/knockoutStats';
import { logosOf } from '../utils/knockoutDraw';
import { isNbaCompetition } from '../utils/nbaPlayoffs';
import { retryFailed, useCustomBracketData } from './useCustomBracketData';
import { useCustomLock } from './useCustomLock';

/**
 * Datos de Más elegidos y del Buscador en unas eliminatorias sorteadas o en un cuadro propio: las
 * elecciones ya cerradas de la liga y el cuadro real de esa competición para compararlas.
 */
export function useKnockoutInsights() {
  const { activeGroupId } = useSession();
  const { setViewerPredictionId } = usePredictionViewer();
  const { leagueKind, activeGroupName, activeGroupCustomCompetition, activeCompetitionExternalId } =
    useActiveLeague();
  const { allGames } = useLeagueMatches();
  const { leaderboardData } = useLeagueRanking();
  const hasLeague = Boolean(activeGroupId);
  const drawn = leagueKind === 'knockoutDraw' || leagueKind === 'season';
  const official = !activeGroupCustomCompetition;

  const predictions = useQuery(leaguePredictionsQuery(activeGroupId));
  const lock = useCustomLock(activeGroupId);
  const bracket = useCustomBracketData(activeGroupId, official, allGames);

  // Lo que se compara es de todos: a quien movió un partido no le vale su cierre.
  const state = lock.state?.shared ?? lock.state;
  const knockoutRounds = state?.knockoutRounds;
  const field = useMemo(
    () =>
      drawn
        ? fieldFromDraw(knockoutRounds ?? [], isNbaCompetition(activeCompetitionExternalId))
        : fieldFromMatches(bracket.matches, official),
    [drawn, knockoutRounds, activeCompetitionExternalId, bracket.matches, official],
  );
  const entries = useMemo(
    () => toKnockoutEntries(predictions.data ?? [], state),
    [predictions.data, state],
  );
  const logos = useMemo(
    () => (official ? logosOf(allGames) : bracket.logos),
    [official, allGames, bracket.logos],
  );

  // Las predicciones no traen la foto; la clasificación de la liga sí.
  const avatarByUserId = useMemo(() => {
    const map = new Map<number, string>();
    for (const row of leaderboardData) {
      if (row.userId !== null && row.avatarUrl) map.set(row.userId, row.avatarUrl);
    }
    return map;
  }, [leaderboardData]);

  // Sin el cierre no se sabe qué se puede enseñar: si no llega, también es un fallo.
  const sentCount = predictions.data?.length ?? 0;
  // En un cuadro propio nadie entra ya desde el primer cierre; en unas eliminatorias sorteadas, sí.
  const entryClosed = state?.fullyLocked || (!drawn && state?.anyLocked);
  const error = predictions.isLoadingError || lock.failed || Boolean(bracket.error);

  return {
    entries,
    field,
    logos,
    /** Predicciones enviadas, se vea ya algo de ellas o no. */
    sentCount,
    /** Se ha cerrado y no la envió nadie. */
    nobodySent: Boolean(entryClosed) && sentCount === 0,
    /** Los grupos ya cerrados, que aquí no salen: solo se comparan los cruces. */
    groupsClosed: state?.lockedGroups,
    nextLockAt: state?.nextLockAt ?? null,
    loading: hasLeague && !error && (predictions.isPending || !state || bracket.loading),
    error,
    retry: () =>
      Promise.all([retryFailed(predictions), lock.failed && lock.retry(), bracket.retry()]),
    hasLeague,
    groupId: activeGroupId,
    leagueName: activeGroupName,
    avatarByUserId,
    openPrediction: setViewerPredictionId,
  };
}
