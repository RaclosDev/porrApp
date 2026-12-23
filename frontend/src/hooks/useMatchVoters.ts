import { useQuery } from '@tanstack/react-query';
import { fetchMatchVoters } from '../services/api';
import { queryKeys } from '../services/queryKeys';
import type { MatchVoters } from '../types/api';

const NO_VOTERS: Omit<MatchVoters, 'matchId'> = { home: [], draw: [], away: [] };

/** Los votantes aún no han llegado: el hueco vacío no significa que nadie haya votado. */
export const votersLoading = (voters: MatchVoters | undefined) => voters?.home === NO_VOTERS.home;

/** Máximo que acepta el servidor por petición. */
const MAX_MATCHES = 60;

/**
 * Votantes de cada signo de los partidos cerrados de una liga, por id de partido. Solo pide los
 * partidos que ya se han cerrado: los abiertos siguen ocultos.
 *
 * Mientras llegan, los de `reserved` salen sin votantes: su tarjeta guarda el hueco de las fotos y no
 * crece de golpe.
 */
export function useMatchVoters(
  groupId: string | number | null | undefined,
  lockedMatchIds: number[],
  reserved: number[] = [],
): Map<number, MatchVoters> {
  const ids = [...new Set(lockedMatchIds)].sort((a, b) => a - b).slice(0, MAX_MATCHES);
  const idsKey = ids.join(',');
  const { data } = useQuery({
    queryKey: queryKeys.matchVoters(groupId ?? null, idsKey),
    queryFn: () => fetchMatchVoters(groupId!, ids),
    enabled: groupId != null && groupId !== '' && ids.length > 0,
    staleTime: 60_000,
  });
  // Tampoco si falla o no hay red: sin respuesta no se sabe quién votó.
  if (!data) return new Map(reserved.map((matchId) => [matchId, { ...NO_VOTERS, matchId }]));
  return new Map(data.map((voters) => [voters.matchId, voters]));
}
