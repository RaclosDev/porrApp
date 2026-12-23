import { useActiveLeague, useMatchRadar } from '../../context/leagueData';
import { hasShownScore, isLiveMatch } from '../../utils/homeMatches';
import { isLolCompetition } from '../../utils/standingsGroups';
import { isTennisCompetition } from '../../utils/tennisDraw';
import InkStamp from '../InkStamp';

/**
 * «En directo» junto al título del ranking: con partidos en juego los puntos son provisionales.
 *
 * Sale solo donde es seguro que esos partidos suman ya: ligas por jornadas con todos los partidos de una
 * competición. El tenis y el LoL puntúan al acabar, y en las ligas que eligen partidos o juntan
 * competiciones el radar trae otros que no son suyos.
 */
export default function RankingLive() {
  const {
    leagueKind,
    activeGroupPoolFormat,
    activeGroupPicksMatches,
    activeGroupMultiCompetition,
    activeCompetitionExternalId,
  } = useActiveLeague();
  const { matchRadar } = useMatchRadar();
  const scoresLive =
    leagueKind === 'matchday' &&
    activeGroupPoolFormat === 'MATCH_DAY' &&
    !activeGroupPicksMatches &&
    !activeGroupMultiCompetition &&
    !isTennisCompetition(activeCompetitionExternalId) &&
    !isLolCompetition(activeCompetitionExternalId);
  if (!scoresLive || !matchRadar.live.some((match) => isLiveMatch(match) && hasShownScore(match)))
    return null;
  return (
    <InkStamp size="sm" className="flex-none mr-auto">
      <span className="live-dot" aria-hidden="true" />
      En directo
    </InkStamp>
  );
}
