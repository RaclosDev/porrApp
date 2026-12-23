import type { QueryClient } from '@tanstack/react-query';
import { whenSessionRestored } from './http';
import {
  boardHistoryQuery,
  boardLeagueQuery,
  boardMatchQuery,
  boardSeasonStandingsQuery,
  pokerHistoryQuery,
  pokerLeagueQuery,
} from './leagueScreenQueries';
import {
  competitionStandingsQuery,
  leaderboardMatchdaysQuery,
  leaderboardQuery,
  leagueCurrentRoundQuery,
  matchesQuery,
  matchRadarQuery,
  myLeagueSummariesQuery,
  myPredictionsQuery,
} from './queries';
import { planWarmUp, type WarmUpPage, type WarmUpPlan } from './warmUpPlan';

/** Descarga el trozo de la pantalla: el mismo `import()` que el de `App.tsx`. */
const LOAD: Record<WarmUpPage, () => Promise<unknown>> = {
  pokerTable: () => import('../pages/PokerLeague'),
  pokerHistory: () => import('../pages/PokerLeague'),
  pokerStatistics: () => import('../pages/PokerLeague'),
  pokerHallOfFame: () => import('../pages/PokerLeague'),
  boardMatch: () => import('../pages/BoardMatchPage'),
  boardHistory: () => import('../pages/BoardHistory'),
  boardLeague: () => import('../pages/BoardLeaguePage'),
  boardTournament: () => import('../pages/BoardTournament'),
  boardRanking: () => import('../pages/BoardRanking'),
};

/** Lo que cada pantalla pide nada más abrirse, con la misma clave y función que la pantalla. */
function prefetch(
  { screen, groupId, hint, needs, matches, search }: WarmUpPlan,
  client: QueryClient,
): void {
  const params = new URLSearchParams(search);
  switch (screen) {
    // La mesa solo pide el histórico con un torneo empezado: eso lo sabe la pantalla al llegar la liga.
    case 'pokerTable':
      void client.prefetchQuery(pokerLeagueQuery(groupId));
      return;
    case 'pokerHistory':
    case 'pokerStatistics':
    case 'pokerHallOfFame':
      void client.prefetchQuery(pokerLeagueQuery(groupId));
      void client.prefetchQuery(pokerHistoryQuery(groupId));
      return;
    case 'boardMatch': {
      void client.prefetchQuery(boardLeagueQuery(groupId));
      const matchId = params.get('m');
      if (matchId) void client.prefetchQuery(boardMatchQuery(groupId, matchId));
      return;
    }
    case 'boardHistory':
      void client.prefetchQuery(boardLeagueQuery(groupId));
      void client.prefetchInfiniteQuery(boardHistoryQuery(groupId));
      return;
    case 'boardLeague':
    case 'boardTournament':
      void client.prefetchQuery(boardLeagueQuery(groupId));
      return;
    case 'boardRanking':
      void client.prefetchQuery(boardLeagueQuery(groupId));
      void client.prefetchQuery(boardSeasonStandingsQuery(groupId));
      return;
    case 'league':
      // Lo mismo que `LeagueDataLoader` pide al saber qué liga es, a la vez que ella y no después.
      if (needs?.ranking) void client.prefetchQuery(leaderboardQuery(groupId));
      if (needs?.matchdays) void client.prefetchQuery(leaderboardMatchdaysQuery(groupId));
      if (needs?.competitionId != null) {
        if (matches) void client.prefetchQuery(matchesQuery(needs.competitionId));
        void client.prefetchQuery(matchRadarQuery(needs.competitionId));
        if (matches && needs.standings)
          void client.prefetchQuery(competitionStandingsQuery(needs.competitionId));
      }
      // El resto de la portada: `matches` solo es cierto en ella.
      if (matches && needs?.ranking) {
        void client.prefetchQuery(myLeagueSummariesQuery(true));
        void client.prefetchQuery(myPredictionsQuery(true));
        if (needs.ownRound) void client.prefetchQuery(leagueCurrentRoundQuery(Number(groupId)));
      }
      return;
    case 'home':
      if (hint === 'poker') {
        void client.prefetchQuery(pokerLeagueQuery(groupId));
        void client.prefetchQuery(pokerHistoryQuery(groupId));
      } else {
        void client.prefetchQuery(boardLeagueQuery(groupId));
        void client.prefetchQuery(boardSeasonStandingsQuery(groupId));
      }
  }
}

/** Ejecuta el plan de `planWarmUp`: descarga el código de la pantalla y pide sus datos. */
export function runWarmUp(plan: WarmUpPlan, client: QueryClient): void {
  if (plan.loadChunk && plan.screen !== 'home' && plan.screen !== 'league') {
    const load = LOAD[plan.screen];
    // El código espera a que la sesión se recupere y a que salgan las peticiones del arranque: así no
    // les quita el sitio (de ellas cuelga todo lo demás) y llega a la vez que la liga y los datos.
    void Promise.resolve(whenSessionRestored()).finally(() =>
      setTimeout(() => void load().catch(() => undefined), 0),
    );
  }
  if (plan.prefetch) prefetch(plan, client);
}

/**
 * Al arrancar, empieza a pedir lo que la pantalla de la dirección va a necesitar sin esperar a saber
 * qué clase de liga es la activa: hasta ahora el código de la pantalla (póker, juegos de mesa) no se
 * pedía hasta conocer la liga, y sus datos hasta tener el código.
 */
export function warmUpScreen(
  location: { pathname: string; search: string },
  client: QueryClient,
): void {
  const plan = planWarmUp(location);
  if (plan) runWarmUp(plan, client);
}
