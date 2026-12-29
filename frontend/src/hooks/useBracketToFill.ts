import { useActiveLeague, useLeagueMatches, useSession } from '../context/leagueData';
import { BRACKET_KINDS } from '../context/leagueKind';
import { missingBracketPicks } from '../utils/bracketMissing';
import { isUnpickedTie, KNOCKOUT_ROUNDS } from '../utils/knockoutRounds';
import { useCustomLock, useLateEntryClosed } from './useCustomLock';
import { useMyLeaguePrediction, useMyPredictionLoad } from './useLeaguePredictions';

/**
 * Hay que ofrecer «Rellenar mi porra»: liga de cuadro abierta, con cruces por jugar y sin rellenar.
 * Lo usan la cabecera (pantalla ancha) y el inicio (móvil), para que digan siempre lo mismo.
 */
export function useBracketToFill(): boolean {
  const { isAuthenticated, activeGroupId } = useSession();
  const { leagueKind, activeGroupIsLocked } = useActiveLeague();
  // La cabecera está en todas las pantallas: en una liga sin cuadro no hay que pedir los partidos.
  const { allGames, loading } = useLeagueMatches(BRACKET_KINDS[leagueKind]);
  const prediction = useMyLeaguePrediction();
  const load = useMyPredictionLoad();
  const lateEntryClosed = useLateEntryClosed();
  const drawn = leagueKind === 'knockoutDraw';
  // Cuadro propio: se guardó antes de que estuvieran todos los cruces y falta completarlo.
  const savedRounds = prediction?.data?.customRounds;
  const unfinished =
    leagueKind === 'customBracket' &&
    Boolean(prediction?.data) &&
    (!savedRounds?.length || savedRounds.some((round) => round.some((pick) => !pick)));
  // Cuadro oficial: corregir un cruce vacía los siguientes, y se puede guardar así.
  const halfDone =
    leagueKind === 'groupStage' &&
    Boolean(prediction?.data && missingBracketPicks(prediction.data));
  const custom = leagueKind === 'customBracket';
  const lock = useCustomLock(custom || (drawn && prediction?.data) ? activeGroupId : null);
  if (
    !isAuthenticated ||
    !BRACKET_KINDS[leagueKind] ||
    activeGroupIsLocked ||
    (lateEntryClosed && !unfinished)
  )
    return false;
  // Sin cierre aún no se puede guardar nada.
  if (custom && !lock.configured) return false;
  if (loading || load.loading || load.failed) return false;
  // En la temporada completa la porra también son sus jornadas, que no van en el cuadro.
  if (!halfDone && (leagueKind === 'season' ? prediction : prediction?.data)) {
    if (unfinished)
      return (
        Boolean(lock.state) &&
        !lock.state?.lockedPicks.some((round) => round.some(Boolean)) &&
        allGames.some((match) => match.round === 'bracket-1' && match.away_team_id)
      );
    if (!drawn) return false;
    // Sorteo a sorteo se guarda cruce a cruce: hecha a medias, o con una ronda nueva, sigue por rellenar.
    const rounds = lock.state?.knockoutRounds ?? [];
    const picks = prediction?.data?.customRounds;
    return rounds.some(
      (round, index) =>
        // Hasta que no está sorteada entera no deja elegir ningún cruce.
        round.drawn &&
        round.ties.some(
          (tie, position) =>
            isUnpickedTie(tie, picks?.[index]?.[position]) && !lock.pickLocked(index, position),
        ),
    );
  }
  return allGames.some(
    (match) =>
      !match.finished &&
      // Un descanso no se elige.
      (match.round !== 'bracket-1' || match.away_team_id) &&
      // En unas eliminatorias la fase de liga no se pronostica: antes del sorteo no hay nada que elegir.
      (leagueKind !== 'knockoutDraw' ||
        match.round === 'playin' ||
        KNOCKOUT_ROUNDS.includes(match.round)),
  );
}
