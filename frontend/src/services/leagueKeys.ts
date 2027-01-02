import type { Group } from '../types/api';
import { tournamentKey } from './endpoints/organizedTournaments';
import { queryKeys } from './queryKeys';

/**
 * Consultas de una liga concreta: solo se vuelven a pedir si están en pantalla. Las usan el aviso del servidor y
 * quien edita la competición, para que los dos refresquen lo mismo. `mine` es la liga si es de quien mira.
 */
export const leagueKeys = (leagueId: string | number, mine?: Group) => [
  queryKeys.group(leagueId),
  queryKeys.groupMembers(leagueId),
  queryKeys.kickedMembers(leagueId),
  queryKeys.poker(leagueId),
  tournamentKey(String(leagueId), false),
  queryKeys.leagueScoring(leagueId),
  queryKeys.leaguePrizes(leagueId),
  queryKeys.predictions(leagueId),
  queryKeys.leaderboard(leagueId),
  queryKeys.leaderboardMatchdays(leagueId),
  queryKeys.matchdayFixtures(leagueId),
  queryKeys.matchFriendPredictions(leagueId),
  queryKeys.matchdayStats(leagueId),
  queryKeys.scorerPick(leagueId),
  queryKeys.customLockState(leagueId),
  queryKeys.matchSelection(leagueId),
  queryKeys.customMatches(leagueId),
  queryKeys.customTeams(leagueId),
  queryKeys.seasonStandings(leagueId),
  // Están en pantalla en casi todas las vistas: solo se piden si la liga es mía, para que
  // el aviso de una liga pública no haga recargar a todos los conectados.
  ...(mine
    ? [
        // El aviso no dice de quién es el cambio: puede ser la porra propia (o su borrado).
        queryKeys.myPredictions(),
        queryKeys.predictionScore(),
        // Las tarjetas de "Mis ligas" muestran miembros e imagen.
        queryKeys.myGroups(),
        // La tabla de equipos de una competición propia va por competición, no por liga.
        ...(mine.customCompetition && mine.competitionId != null
          ? [queryKeys.competitionStandings(mine.competitionId)]
          : []),
      ]
    : []),
];
