import { useMemo } from 'react';
import { keepPreviousData, queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import {
  fetchCustomMatches,
  fetchGroup,
  fetchLeaderboardMatchdays,
  fetchMatchRadar,
  fetchTournamentFormat,
  fetchTournamentGroupOdds,
  fetchTournamentStandings,
  fetchTournamentTopScorers,
} from '../services/api';
import { isApiError } from '../services/apiError';
import { queryKeys } from '../services/queryKeys';
import { serverNow } from '../services/serverClock';
import {
  leaderboardQuery,
  leaguePredictionsQuery,
  loadMatches,
  matchesCopyKey,
  myGroupsQuery,
} from '../services/queries';
import { useAppStore } from '../store/useAppStore';
import type {
  Group,
  LeagueCompetition,
  MatchRadar,
  SeasonPhase,
  TournamentFormat,
} from '../types/api';
import { WORLD_CUP_2026_FORMAT } from '../utils/firstKnockoutRound';
import { localCopy } from './localCopy';
import { useLeagueDataWanted } from './leagueDataRoute';
import { isScoreboardLeague } from '../utils/scoreboardLeague';
import { MATCH_KINDS, leagueKindOf, type LeagueKind } from './leagueKind';
import { isKnockoutOnlyCup } from '../utils/knockoutDrawPending';
import { isNbaRegularSeason } from '../utils/nbaPlayoffs';

/** Competiciones en las que se predice el ganador, sin empate: la NFL, la NBA y el LoL. */
const isWinnerOnlyCompetition = (externalId: string | null | undefined): boolean =>
  externalId === 'nfl' ||
  externalId === 'nba' ||
  isNbaRegularSeason(externalId) ||
  Boolean(externalId?.startsWith('lol.'));

// Valores vacíos compartidos (referencia estable). Se tipan como mutables para que
// se unan sin fricción con el tipo de cada consulta.
const EMPTY_OBJECT = Object.freeze({}) as Record<string, never>;
const EMPTY_ARRAY = Object.freeze([]) as never[];
const EMPTY_COMPETITIONS: LeagueCompetition[] = [];
const EMPTY_PHASES: SeasonPhase[] = [];
const EMPTY_RADAR = Object.freeze({ live: [], last: [], next: [] }) as MatchRadar;
const NO_GROUP_NAME = 'Ninguna liga seleccionada';

// Copia de «todos los partidos» de cuando la app pedía partidos sin liga: mezclaba deportes y
// competiciones y podía tener partidos ya jugados como pendientes. Ya no se pide; se borra. Las
// copias del Mundial con nombre genérico se guardan ahora con el suyo.
try {
  localStorage.removeItem('cached_matches_all');
  localStorage.removeItem('cached_official_standings');
  localStorage.removeItem('cached_official_odds');
} catch {
  /* almacenamiento bloqueado */
}

/** La respuesta trae los cruces de la primera ronda: sin ellos no hay cuadro que pintar. */
const isTournamentFormat = (value: unknown): value is TournamentFormat =>
  Boolean(value) &&
  Array.isArray((value as TournamentFormat).firstKnockoutRound) &&
  (value as TournamentFormat).firstKnockoutRound.length > 0 &&
  Array.isArray((value as TournamentFormat).groups);

const isObject = (value: unknown): value is object =>
  Boolean(value) && typeof value === 'object' && typeof value !== 'function';

/** Lo que falta para un segundo después de cerrarse la liga entera, o null si ya consta cerrada o no tiene hora. */
const untilLock = (group: Partial<Group> | undefined): number | null =>
  group?.lockDate && !group.isLocked
    ? Date.parse(group.lockDate) + 1000 - (serverNow() ?? Date.now())
    : null;

/**
 * La liga activa; sin ninguna elegida, solo el nombre que lo dice. Al llegar su cierre se vuelve a pedir, y con
 * ella pasan a cerrado todas las pantallas.
 */
export const activeGroupQuery = (activeGroupId: string) =>
  queryOptions<Partial<Group>>({
    queryKey: queryKeys.group(activeGroupId),
    queryFn: () =>
      activeGroupId ? fetchGroup(activeGroupId) : Promise.resolve({ name: NO_GROUP_NAME }),
    refetchInterval: ({ state }) => {
      const left = untilLock(state.data);
      // Un temporizador de más de 24 días salta al momento: como mucho, un día.
      return left !== null && (left > 0 ? Math.min(left, 86_400_000) : 60_000);
    },
    // Con la app en segundo plano no se mira: puede haberse cerrado mientras tanto.
    refetchOnWindowFocus: ({ state }) => (untilLock(state.data) ?? 1) <= 0 && 'always',
  });

/** Quién usa la app y qué liga tiene abierta. */
export const useSession = () =>
  useAppStore(
    useShallow((s) => ({
      activeGroupId: s.activeGroupId,
      userId: s.userId,
      userName: s.userName,
      isAuthenticated: s.isAuthenticated,
      isDemoMode: s.isDemoMode,
      choosingLeague: s.choosingLeague,
      changeGroup: s.changeGroup,
      setUserName: s.setUserName,
      exitDemoMode: s.exitDemoMode,
    })),
  );

/** La porra de otra persona que se está mirando, y cómo abrirla o cerrarla. */
export const usePredictionViewer = () =>
  useAppStore(
    useShallow((s) => ({
      viewerPredictionId: s.viewerPredictionId,
      setViewerPredictionId: s.setViewerPredictionId,
    })),
  );

/** Estado de la liga activa, con los datos en bruto que usan los demás hooks de este módulo. */
export function useLeagueState() {
  const { activeGroupId, isAuthenticated, choosingLeague } = useSession();

  const { data: userGroups, isError: userGroupsError } = useQuery(myGroupsQuery(isAuthenticated));

  // La lista trae la liga con lo que hace falta para abrirla mientras llega, o si no llega.
  const listed = Array.isArray(userGroups)
    ? userGroups.find((g) => g.id.toString() === activeGroupId?.toString())
    : undefined;

  const {
    data: loadedGroup,
    isPending: groupPending,
    error: groupError,
  } = useQuery({
    ...activeGroupQuery(activeGroupId),
    placeholderData: () => {
      if (!activeGroupId) return { name: NO_GROUP_NAME };
      // Entera: con solo parte de sus datos se colaba un momento otra pantalla.
      return listed;
    },
  });

  // Un corte o un fallo del servidor no cierra la liga; un 403 o un 404 sí.
  const groupErrorIsPassing =
    Boolean(groupError) &&
    (!isApiError(groupError) || groupError.status === 0 || groupError.status >= 500);
  const groupInfo = loadedGroup ?? (groupErrorIsPassing ? listed : undefined);

  // Sin liga no hay competición ni formato: nada se rellena con los de la liga anterior.
  const activeCompetitionId = activeGroupId ? (groupInfo?.competitionId ?? null) : null;
  const activeGroupPoolFormat = (activeGroupId && groupInfo?.poolFormat) || null;
  const loadingGroup = Boolean(activeGroupId && groupPending);
  const visibleGroupError = groupInfo && groupErrorIsPassing ? null : groupError;
  const leagueKind: LeagueKind = leagueKindOf({
    hasLeague: Boolean(activeGroupId),
    loading: loadingGroup || choosingLeague,
    error: Boolean(visibleGroupError),
    league: groupInfo,
  });

  return {
    groupInfo,
    /** Hay liga activa y ya se sabe a qué competición pertenece. */
    competitionReady: Boolean(activeGroupId) && activeCompetitionId != null,
    /** Clase de la liga activa: decide qué enseña cada pantalla (ver `leagueKind.ts`). */
    leagueKind,
    loadingGroup,
    groupError: visibleGroupError,
    activeGroupName: groupInfo?.name || NO_GROUP_NAME,
    activeGroupAdmin: groupInfo?.adminParticipantName || null,
    activeGroupAdminId: groupInfo?.adminUserId || null,
    activeGroupAdminIds:
      groupInfo?.adminUserIds ?? (groupInfo?.adminUserId ? [groupInfo.adminUserId] : []),
    activeGroupPoolFormat,
    activeGroupCustomCompetition: Boolean(groupInfo?.customCompetition),
    // NFL, NBA y LoL: se predice quién gana, sin empate, así que los votos van en dos columnas.
    activeGroupWinnerOnly:
      isWinnerOnlyCompetition(groupInfo?.competitionExternalId) && !groupInfo?.multiCompetition,
    // Copa por eliminatorias (Copa del Rey…): el servidor no devuelve tabla. Los playoffs de la NBA
    // sí tienen la de la temporada regular.
    activeCompetitionKnockoutCup:
      groupInfo?.formatType === 'TOURNAMENT' &&
      groupInfo?.competitionExternalId !== 'nba' &&
      (Boolean(groupInfo?.knockoutDraw) || isKnockoutOnlyCup(groupInfo?.competitionExternalId)),
    // Liga por jornadas que elige sus partidos (de una o de varias competiciones).
    activeGroupPicksMatches: groupInfo?.matchSelection === 'CUSTOM',
    activeGroupMultiCompetition: Boolean(groupInfo?.multiCompetition),
    // Temporada completa: las fases que juega (zonas, jornadas y eliminatorias).
    activeGroupSeasonPhases: (leagueKind === 'season' && groupInfo?.seasonPhases) || EMPTY_PHASES,
    // Las competiciones de una liga que junta varias, para elegir cuál se ve en la Tabla.
    activeGroupCompetitions:
      (groupInfo?.multiCompetition && groupInfo.competitions) || EMPTY_COMPETITIONS,
    // El pichichi que se elige dentro del cuadro de un torneo con grupos.
    activeGroupPichichi: leagueKind === 'groupStage' && Boolean(groupInfo?.pichichi),
    // El que se elige aparte, en una liga de fútbol por jornadas.
    activeGroupScorerPick: leagueKind === 'matchday' && Boolean(groupInfo?.pichichi),
    // Rondas del torneo con grupos de la liga: llegan con ella, sin pedir el torneo.
    activeTournamentRounds: groupInfo?.tournamentRounds ?? null,
    activeGroupIsLocked: Boolean(groupInfo?.isLocked),
    activeGroupLockDate: groupInfo?.lockDate || null,
    activeGroupRules: groupInfo?.rules || '',
    activeCompetitionId,
    // Una liga de varias competiciones no es la porra de una sola (la imagen para compartir lo dice).
    activeCompetitionName: groupInfo?.multiCompetition ? null : groupInfo?.competitionName || null,
    activeCompetitionExternalId: groupInfo?.competitionExternalId || null,
    userGroups: Array.isArray(userGroups) ? userGroups : EMPTY_ARRAY,
    // Con la lista a la vista, un fallo al refrescarla no la quita. Y al repetirla tras un error aún no se
    // sabe si hay ligas: darla por cargada y vacía sacaba de la pantalla a quien estaba en ella.
    userGroupsFailed: userGroupsError && userGroups === undefined,
    userGroupsLoaded: !isAuthenticated || userGroups !== undefined,
  };
}

/** La liga activa: sus datos, su competición y la lista de ligas del usuario. */
export function useActiveLeague() {
  const { groupInfo, competitionReady, ...league } = useLeagueState();
  return league;
}

/** Marcador en directo, últimos resultados y próximos partidos de la competición activa. */
export function useMatchRadar() {
  const wanted = useLeagueDataWanted();
  const {
    competitionReady,
    activeCompetitionId,
    activeGroupCustomCompetition: isCustomCompetition,
  } = useLeagueState();
  const {
    data: radar,
    isError: radarFailed,
    isPending: radarPending,
    refetch: refetchRadar,
  } = useQuery({
    queryKey: queryKeys.radar(activeCompetitionId),
    queryFn: () => (isCustomCompetition ? EMPTY_RADAR : fetchMatchRadar(activeCompetitionId!)),
    enabled: wanted && competitionReady && !isCustomCompetition,
  });
  return {
    matchRadar: competitionReady && isObject(radar) ? radar : EMPTY_RADAR,
    /** El radar aún no ha llegado: evita decir «no hay partidos» mientras se pide. */
    loadingMatchRadar: competitionReady && !isCustomCompetition && radarPending && !radarFailed,
    /** No se ha podido pedir y no hay nada guardado que enseñar: no es lo mismo que no tener partidos. */
    matchRadarError: competitionReady && radarFailed && !isObject(radar),
    retryMatchRadar: refetchRadar,
  };
}

/** Todos los partidos de la competición activa. Con `needed` a `false` no se piden: solo los ya guardados. */
export function useLeagueMatches(needed = true) {
  const activeGroupId = useAppStore((s) => s.activeGroupId);
  const wanted = useLeagueDataWanted();
  const {
    competitionReady,
    loadingGroup,
    activeCompetitionId,
    activeGroupCustomCompetition: isCustomCompetition,
  } = useLeagueState();

  const matchesCacheKey = matchesCopyKey(activeCompetitionId);
  const {
    data: matches,
    isLoading: loadingMatches,
    isError: matchesFailed,
    refetch: refetchMatches,
  } = useQuery({
    queryKey: isCustomCompetition
      ? queryKeys.customMatches(activeGroupId)
      : queryKeys.matches(activeCompetitionId),
    enabled: needed && wanted && (isCustomCompetition ? Boolean(activeGroupId) : competitionReady),
    queryFn: async () => {
      if (isCustomCompetition && activeGroupId) {
        return fetchCustomMatches(Number(activeGroupId));
      }
      return loadMatches(activeCompetitionId!);
    },
    placeholderData: () => {
      if (isCustomCompetition || !competitionReady) return undefined;
      const cached = localCopy.read(matchesCacheKey);
      return Array.isArray(cached) && cached.length > 0 ? cached : undefined;
    },
  });

  const nameToIdMap = useMemo(() => {
    if (!Array.isArray(matches)) return EMPTY_OBJECT;
    return matches.reduce<Record<string, number>>((acc, m) => {
      if (m?.home && m?.home_team_id != null) acc[m.home] = m.home_team_id;
      if (m?.away && m?.away_team_id != null) acc[m.away] = m.away_team_id;
      return acc;
    }, {});
  }, [matches]);

  return {
    allGames: competitionReady && Array.isArray(matches) ? matches : EMPTY_ARRAY,
    nameToIdMap,
    loading: loadingGroup || (loadingMatches && !matches),
    /** No se han podido pedir y no hay ninguno guardado. */
    matchesError: matchesFailed && !Array.isArray(matches),
    retryMatches: refetchMatches,
  };
}

/**
 * Datos oficiales del torneo con fase de grupos de la liga activa: clasificación de grupos, cuotas
 * por grupo y goleadores. Solo se piden en una liga de esa clase (`groupStage`); en cualquier otra
 * quedan vacíos.
 */
export function useTournamentData() {
  const { leagueKind, activeCompetitionId, activeGroupPichichi: pichichi } = useLeagueState();
  const tournamentId = leagueKind === 'groupStage' ? activeCompetitionId : null;
  const groupStage = tournamentId != null;

  const { data: standings, isLoading: loadingStandings } = useQuery({
    queryKey: queryKeys.tournamentStandings(tournamentId),
    enabled: groupStage,
    queryFn: async () => {
      const data = await fetchTournamentStandings(tournamentId as number);
      localCopy.write(`cached_tournament_standings_${tournamentId}`, data);
      return data;
    },
    placeholderData: (previous) =>
      localCopy.objectOr(`cached_tournament_standings_${tournamentId}`, previous),
  });

  const { data: odds } = useQuery({
    queryKey: queryKeys.tournamentGroupOdds(tournamentId),
    enabled: groupStage,
    queryFn: async () => {
      const data = await fetchTournamentGroupOdds(tournamentId as number);
      localCopy.write(`cached_tournament_group_odds_${tournamentId}`, data);
      return data;
    },
    placeholderData: (previous) =>
      localCopy.objectOr(`cached_tournament_group_odds_${tournamentId}`, previous),
  });

  // La forma de un torneo no cambia: se pide una vez y se guarda para la próxima visita.
  const { data: format, isLoading: loadingFormat } = useQuery({
    queryKey: queryKeys.tournamentFormat(tournamentId),
    enabled: groupStage,
    staleTime: Infinity,
    retry: 1,
    queryFn: async () => {
      const data = await fetchTournamentFormat(tournamentId as number);
      localCopy.write(`cached_tournament_format_${tournamentId}`, data);
      return data;
    },
    placeholderData: (previous) =>
      localCopy.objectOr(`cached_tournament_format_${tournamentId}`, previous),
  });

  const {
    data: topScorers,
    isLoading: topScorersLoading,
    isError: topScorersError,
    refetch: refreshTopScorers,
  } = useQuery({
    queryKey: queryKeys.tournamentTopScorers(tournamentId),
    queryFn: () => fetchTournamentTopScorers(tournamentId as number),
    enabled: pichichi && groupStage,
    staleTime: 300_000,
    retry: 1,
    placeholderData: keepPreviousData,
  });

  return {
    /** Competición del torneo con grupos de la liga activa, o `null` si la liga no es de esa clase. */
    tournamentId,
    /** Puntos de cada selección por grupo: grupo → equipo → estadística. */
    groupStandings: groupStage && isObject(standings) ? standings : EMPTY_OBJECT,
    /** Selecciones de cada grupo con sus cuotas, para ordenar el cuadro antes del torneo. */
    groupOdds: groupStage && isObject(odds) ? odds : EMPTY_OBJECT,
    /**
     * Forma del torneo (grupos, terceros que pasan y dónde empieza su cuadro). Si el servidor no la
     * da, la del Mundial, que es la de todos los cuadros anteriores.
     */
    format: groupStage && isTournamentFormat(format) ? format : WORLD_CUP_2026_FORMAT,
    /** Aún no se sabe la forma del torneo: su cuadro no se puede pintar todavía. */
    loadingFormat: groupStage && loadingFormat && !isTournamentFormat(format),
    loading: groupStage && loadingStandings && !standings,
    /** La liga juega el pichichi (y se piden los goleadores). */
    pichichi,
    topScorers: pichichi && Array.isArray(topScorers) ? topScorers : EMPTY_ARRAY,
    topScorersLoading: pichichi && topScorersLoading,
    topScorersError: pichichi && topScorersError,
    refreshTopScorers,
  };
}

/**
 * Una liga de juegos de mesa no tiene ranking de predicciones (el servidor lo rechaza). Hasta saber qué
 * liga es no se pide: así no sale una petición de más al abrir el marcador.
 */
export const hasPredictionRanking = (
  activeGroupId: string | null | undefined,
  groupInfo: Pick<Group, 'kind'> | null | undefined,
) =>
  Boolean(activeGroupId && groupInfo) &&
  !isScoreboardLeague(groupInfo) &&
  groupInfo?.kind !== 'TOURNAMENT' &&
  groupInfo?.kind !== 'POKER';

/** Ranking de la liga activa y pronósticos ya descargados. */
export function useLeagueRanking() {
  const activeGroupId = useAppStore((s) => s.activeGroupId);
  const wanted = useLeagueDataWanted();
  const { leagueKind, groupInfo } = useLeagueState();
  const isMatchdayPool = MATCH_KINDS[leagueKind];
  const hasRanking = hasPredictionRanking(activeGroupId, groupInfo);

  // Los pronósticos de toda la liga son pesados: aquí solo se leen de la caché. Los piden las
  // pantallas que los usan (useLeaguePredictions); el resto no los descarga.
  const { data: predictions } = useQuery({
    ...leaguePredictionsQuery(activeGroupId),
    enabled: false,
  });

  const {
    data: leaderboard,
    error: leaderboardError,
    isPending: leaderboardPending,
    refetch: refetchLeaderboard,
  } = useQuery({ ...leaderboardQuery(activeGroupId), enabled: wanted && hasRanking });

  const { data: leaderboardMatchdays, isLoading: loadingMatchdays } = useQuery({
    queryKey: queryKeys.leaderboardMatchdays(activeGroupId),
    queryFn: () => fetchLeaderboardMatchdays(activeGroupId),
    enabled: wanted && Boolean(activeGroupId && isMatchdayPool),
    staleTime: 60_000,
  });

  return {
    participantsHashes: Array.isArray(predictions) ? predictions : EMPTY_ARRAY,
    leaderboardData: Array.isArray(leaderboard) ? leaderboard : EMPTY_ARRAY,
    leaderboardMatchdays: Array.isArray(leaderboardMatchdays) ? leaderboardMatchdays : EMPTY_ARRAY,
    /** Ranking aún sin datos: evita mostrar un podio a cero mientras carga. */
    loadingLeaderboard: hasRanking && leaderboardPending && !leaderboardError,
    /** Las jornadas aún no han llegado; si fallan, el ranking sale sin ellas. */
    loadingMatchdays,
    /** El ranking no ha podido cargarse y no hay ninguno guardado: no es una liga sin participantes. */
    leaderboardError: Boolean(hasRanking && leaderboardError) && !Array.isArray(leaderboard),
    retryLeaderboard: refetchLeaderboard,
  };
}

/** Recarga los datos de la liga activa (tras guardar, aceptar o borrar un pronóstico). */
export function useRefreshLeague() {
  const queryClient = useQueryClient();
  const activeGroupId = useAppStore((s) => s.activeGroupId);
  return () =>
    Promise.all(
      [
        queryKeys.group(activeGroupId),
        queryKeys.groupMembers(activeGroupId),
        queryKeys.customMatches(activeGroupId),
        queryKeys.customTeams(activeGroupId),
        queryKeys.predictions(activeGroupId),
        queryKeys.myPredictions(),
        queryKeys.leaderboard(activeGroupId),
        queryKeys.leaderboardMatchdays(activeGroupId),
        queryKeys.matchdayFixtures(activeGroupId),
        queryKeys.predictionScore(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}
