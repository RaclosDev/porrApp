import { useActiveLeague, useLeagueMatches, useSession } from '../context/leagueData';
import { BRACKET_KINDS } from '../context/leagueKind';
import { KNOCKOUT_ROUNDS } from '../utils/knockoutRounds';
import { useLateEntryClosed } from './useCustomLock';
import { useMyLeaguePrediction, useMyPredictionLoad } from './useLeaguePredictions';

/**
 * Hay que ofrecer «Rellenar mi porra»: liga de cuadro abierta, con cruces por jugar y sin rellenar.
 * Lo usan la cabecera (pantalla ancha) y el inicio (móvil), para que digan siempre lo mismo.
 */
export function useBracketToFill(): boolean {
  const { isAuthenticated } = useSession();
  const { leagueKind, activeGroupIsLocked } = useActiveLeague();
  // La cabecera está en todas las pantallas: en una liga sin cuadro no hay que pedir los partidos.
  const { allGames, loading } = useLeagueMatches(BRACKET_KINDS[leagueKind]);
  const prediction = useMyLeaguePrediction();
  const load = useMyPredictionLoad();
  const lateEntryClosed = useLateEntryClosed();
  if (!isAuthenticated || !BRACKET_KINDS[leagueKind] || activeGroupIsLocked || lateEntryClosed)
    return false;
  if (loading || load.loading || load.failed) return false;
  // En la temporada completa la porra también son sus jornadas, que no van en el cuadro.
  if (leagueKind === 'season' ? prediction : prediction?.data) return false;
  return allGames.some(
    (match) =>
      !match.finished &&
      // En unas eliminatorias la fase de liga no se pronostica: antes del sorteo no hay nada que elegir.
      (leagueKind !== 'knockoutDraw' ||
        match.round === 'playin' ||
        KNOCKOUT_ROUNDS.includes(match.round)),
  );
}
