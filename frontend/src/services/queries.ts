/** Opciones de consulta compartidas por varios componentes (misma clave, misma función). */
import { queryOptions } from '@tanstack/react-query';
import { localCopy } from '../context/localCopy';
import {
  CURRENT_ROUND,
  fetchCompetitionStandings,
  fetchFeaturedGroup,
  fetchLeaderboard,
  fetchLeaderboardLogs,
  fetchLeaderboardMatchdays,
  fetchMatchdayFixtures,
  fetchMatches,
  fetchMatchRadar,
  fetchMyGroups,
  fetchMyLeagueSummaries,
  fetchMyPredictions,
  fetchTournamentOfficialBracket,
  fetchPredictions,
  fetchPredictionScore,
} from './api';
import { isApiError } from './apiError';
import { fetchSeasonStandings } from './endpoints/leagues';
import { fetchBoardLeagues } from './endpoints/board';
import { queryKeys } from './queryKeys';

/**
 * Las ligas del usuario, también las de juegos de mesa (`kind: 'SCOREBOARD'`): cualquiera puede ser
 * la liga activa, y su clase (`leagueKindOf`) decide qué enseña cada pantalla.
 */
export const myGroupsQuery = (isAuthenticated: boolean) =>
  queryOptions({
    queryKey: queryKeys.myGroups(isAuthenticated),
    queryFn: async () => (isAuthenticated ? fetchMyGroups() : []),
    staleTime: 60_000,
  });

/** Las ligas de juegos de mesa del usuario, para Mis ligas y el selector de la cabecera. */
export const myTrackersQuery = (isAuthenticated: boolean) =>
  queryOptions({
    queryKey: queryKeys.trackers(),
    queryFn: fetchBoardLeagues,
    enabled: isAuthenticated,
    staleTime: 60_000,
  });

/** Posición, puntos y predicciones pendientes del usuario en cada liga. */
export const myLeagueSummariesQuery = (isAuthenticated: boolean) =>
  queryOptions({
    queryKey: queryKeys.myLeagueSummaries(),
    queryFn: fetchMyLeagueSummaries,
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

/** Copia de los partidos de una competición en el dispositivo, para pintar algo al abrir la app. */
export const matchesCopyKey = (competitionId: number | null) => `cached_matches_${competitionId}`;

/** Pide los partidos de una competición y guarda la copia. */
export async function loadMatches(competitionId: number) {
  const data = (await fetchMatches(competitionId)) || [];
  localCopy.write(matchesCopyKey(competitionId), data);
  return data;
}

/** Todos los partidos de una competición oficial. */
export const matchesQuery = (competitionId: number) =>
  queryOptions({
    queryKey: queryKeys.matches(competitionId),
    queryFn: () => loadMatches(competitionId),
  });

/** Marcador en directo, últimos resultados y próximos partidos de una competición oficial. */
export const matchRadarQuery = (competitionId: number) =>
  queryOptions({
    queryKey: queryKeys.radar(competitionId),
    queryFn: () => fetchMatchRadar(competitionId),
  });

/** Tabla de equipos de una competición oficial. */
export const competitionStandingsQuery = (competitionId: number | null) =>
  queryOptions({
    queryKey: queryKeys.competitionStandings(competitionId),
    queryFn: () => fetchCompetitionStandings(competitionId),
    staleTime: 120_000,
  });

/** Los partidos de la jornada en curso de una liga: lo que enseña su portada. */
export const leagueCurrentRoundQuery = (groupId: number | null) =>
  queryOptions({
    queryKey: queryKeys.leagueCurrentRound(groupId),
    queryFn: () => fetchMatchdayFixtures(groupId as number, CURRENT_ROUND),
    staleTime: 60_000,
  });

/** Clasificación de una liga. */
export const leaderboardQuery = (groupId: string) =>
  queryOptions({
    queryKey: queryKeys.leaderboard(groupId),
    queryFn: () => fetchLeaderboard(groupId),
  });

/**
 * Liga pública destacada; no hay ninguna si el backend responde 404. Otros fallos (un despliegue,
 * un arranque en frío) se reintentan para que la portada no se quede sin clasificación ni cromos.
 */
export const featuredGroupQuery = () =>
  queryOptions({
    queryKey: queryKeys.featuredGroup(),
    queryFn: fetchFeaturedGroup,
    staleTime: 5 * 60_000,
    retry: (failureCount, error) => !isApiError(error, 404) && failureCount < 3,
  });

/** Cuadro oficial; lo invalida el WebSocket cuando cambia un resultado. */
export const tournamentOfficialBracketQuery = (competitionId: number | null) =>
  queryOptions({
    queryKey: queryKeys.tournamentOfficialBracket(competitionId),
    queryFn: () => fetchTournamentOfficialBracket(competitionId as number),
    enabled: competitionId != null,
    staleTime: 60_000,
  });

/** Desglose de puntos de un pronóstico; el cálculo es costoso, así que se reutiliza 60 s. */
export const predictionScoreQuery = (predictionId: number | string) =>
  queryOptions({
    queryKey: queryKeys.predictionScore(String(predictionId)),
    queryFn: () => fetchPredictionScore(predictionId),
    staleTime: 60_000,
  });

/** Registro de puntos de toda la liga; solo lo pide la gráfica de evolución por partidos. */
export const leaderboardLogsQuery = (groupId: number | string) =>
  queryOptions({
    queryKey: queryKeys.leaderboardLogs(groupId),
    queryFn: () => fetchLeaderboardLogs(groupId),
    staleTime: 60_000,
  });

/** Jornadas de la liga con sus puntos; la jornada actual viene marcada con `current`. */
export const leaderboardMatchdaysQuery = (groupId: number | string) =>
  queryOptions({
    queryKey: queryKeys.leaderboardMatchdays(groupId),
    queryFn: () => fetchLeaderboardMatchdays(groupId),
    staleTime: 60_000,
  });

/**
 * Pronósticos de todos los participantes de una liga, con sus cuadros. Es una respuesta pesada:
 * solo la piden las pantallas que la usan (ver `useLeaguePredictions`).
 */
export const leaguePredictionsQuery = (groupId: string | null) =>
  queryOptions({
    queryKey: queryKeys.predictions(groupId),
    queryFn: () => fetchPredictions(groupId),
    enabled: Boolean(groupId),
    retry: 1,
  });

/** Pronósticos del usuario en todas sus ligas: basta para saber si ya tiene porra en una. */
export const myPredictionsQuery = (isAuthenticated: boolean) =>
  queryOptions({
    queryKey: queryKeys.myPredictions(),
    queryFn: fetchMyPredictions,
    enabled: isAuthenticated,
    staleTime: 60_000,
  });

/** Temporada completa: tablas y zonas de la predicción de la clasificación, con su cierre. */
export const seasonStandingsQuery = (groupId: string | null | undefined) =>
  queryOptions({
    queryKey: queryKeys.seasonStandings(groupId ?? undefined),
    queryFn: () => fetchSeasonStandings(Number(groupId)),
    enabled: Boolean(groupId),
    staleTime: 60_000,
  });
