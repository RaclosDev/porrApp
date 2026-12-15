/**
 * Las consultas de las pantallas de póker y de juegos de mesa, con la misma clave y la misma
 * función aquí que en la pantalla: así `screenWarmup` puede pedirlas antes de que el código de la
 * pantalla haya llegado y la pantalla las encuentra ya pedidas. Van aparte de `queries.ts` para que
 * el arranque (que importa ese archivo) no cargue las llamadas de póker y de juegos.
 */
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { fetchBoardLeague, fetchHistory, fetchMatch, fetchStandings } from './endpoints/board';
import { fetchPokerHistory, fetchPokerLeague } from './endpoints/poker';
import { queryKeys } from './queryKeys';

export const pokerLeagueQuery = (leagueId: string) =>
  queryOptions({
    queryKey: queryKeys.poker(leagueId),
    queryFn: () => fetchPokerLeague(leagueId),
  });

export const pokerHistoryQuery = (leagueId: string) =>
  queryOptions({
    queryKey: queryKeys.pokerHistory(leagueId),
    queryFn: () => fetchPokerHistory(leagueId),
  });

export const boardLeagueQuery = (leagueId: string) =>
  queryOptions({
    queryKey: queryKeys.tracker(leagueId),
    queryFn: () => fetchBoardLeague(leagueId),
    retry: false,
  });

export const boardMatchQuery = (leagueId: string, matchId: string) =>
  queryOptions({
    queryKey: queryKeys.boardMatch(leagueId, matchId),
    queryFn: () => fetchMatch(leagueId, matchId),
    retry: false,
  });

/** Las posiciones de la temporada que enseña el inicio de una liga de juegos. */
export const boardSeasonStandingsQuery = (leagueId: string) =>
  queryOptions({
    queryKey: queryKeys.boardStandings(leagueId, null, undefined),
    queryFn: () => fetchStandings(leagueId),
  });

export const boardHistoryQuery = (leagueId: string) =>
  infiniteQueryOptions({
    queryKey: queryKeys.boardHistory(leagueId),
    queryFn: ({ pageParam }) => fetchHistory(leagueId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
