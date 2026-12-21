import {
  useActiveLeague,
  useLeagueMatches,
  useLeagueRanking,
  useMatchRadar,
  useSession,
} from '../../context/leagueData';

/** Todas las piezas a la vez, para los tests que miran cómo cambian juntas. */
export const useAllLeagueData = () => ({
  ...useSession(),
  ...useActiveLeague(),
  ...useLeagueMatches(),
  ...useMatchRadar(),
  ...useLeagueRanking(),
});
