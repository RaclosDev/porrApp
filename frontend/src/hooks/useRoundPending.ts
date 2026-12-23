import { useQuery } from '@tanstack/react-query';
import { leagueCurrentRoundQuery } from '../services/queries';
import { openWithoutPrediction } from '../utils/matchday';

/**
 * Partidos abiertos y sin predicción de la jornada en curso, que es la que enseña la portada: el
 * resumen de la liga solo cuenta los que cierran en los próximos días. `null` mientras no se sepa.
 */
export function useRoundPending(groupId: string, survivor: boolean, enabled: boolean) {
  const { data } = useQuery({
    ...leagueCurrentRoundQuery(Number(groupId)),
    enabled: enabled && Boolean(groupId),
  });
  if (!enabled) return 0;
  return data ? openWithoutPrediction(data, survivor) : null;
}
