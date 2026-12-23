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
  const ids = [...new Set(lockedMatchIds)].sort((a, b) => a - b);
  const idsKey = ids.join(',');
  const { data, isError } = useQuery({
    queryKey: queryKeys.matchVoters(groupId ?? null, idsKey),
    // En tandas: una ronda grande de tenis pasa del máximo.
    queryFn: async () =>
      (
        await Promise.all(
          ids.flatMap((_, i) =>
            i % MAX_MATCHES ? [] : fetchMatchVoters(groupId!, ids.slice(i, i + MAX_MATCHES)),
          ),
        )
      ).flat(),
    enabled: Boolean(groupId && ids.length),
    staleTime: 60_000,
  });
  // Si falla no se guarda hueco ni se dice nada: sin respuesta no se sabe quién votó. El servidor no manda
  // los partidos que nadie predijo: su hueco se queda, para que no salte.
  return new Map<number, MatchVoters>([
    ...(data || !isError ? reserved : []).map((matchId): [number, MatchVoters] => [
      matchId,
      { ...(data ? { home: [], draw: [], away: [] } : NO_VOTERS), matchId },
    ]),
    ...(data ?? []).map((voters): [number, MatchVoters] => [voters.matchId, voters]),
  ]);
}
