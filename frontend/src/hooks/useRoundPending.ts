import { useQuery } from '@tanstack/react-query';
import { CURRENT_ROUND, fetchMatchdayFixtures } from '../services/api';
import { queryKeys } from '../services/queryKeys';
import { openWithoutPrediction } from '../utils/matchday';

/**
 * Partidos abiertos y sin predicción de la jornada en curso, que es la que enseña la portada: el
 * resumen de la liga solo cuenta los que cierran en los próximos días. `null` mientras no se sepa.
 */
export function useRoundPending(groupId: string, survivor: boolean, enabled: boolean) {
  const { data } = useQuery({
    queryKey: queryKeys.leagueCurrentRound(Number(groupId)),
    queryFn: () => fetchMatchdayFixtures(Number(groupId), CURRENT_ROUND),
    enabled: enabled && Boolean(groupId),
    staleTime: 60_000,
  });
  if (!enabled) return 0;
  return data ? openWithoutPrediction(data, survivor) : null;
}
