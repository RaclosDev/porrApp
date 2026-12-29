import { pointsUnit } from '../utils/points';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useActiveLeague, useLeagueMatches, useSession } from '../context/leagueData';
import { fetchCustomStandings, fetchCustomTeams } from '../services/api';
import { competitionStandingsQuery, leagueCurrentRoundQuery } from '../services/queries';
import { queryKeys } from '../services/queryKeys';
import { computeCustomGroupTables } from '../utils/customBracket';
import { KNOCKOUT_ROUNDS } from '../utils/knockoutRounds';
import { computeSwissStandings } from '../utils/officialTournament';
import { groupStandings, isLolCompetition } from '../utils/standingsGroups';
import { isNbaCompetition, isNbaRegularSeason } from '../utils/nbaPlayoffs';
import { normalizeCountryName } from '../utils/constants';
import {
  currentRoundMatches,
  fixtureAsMatch,
  nextGroupName,
  undatedRoundTitles,
  upcomingMatches,
} from '../utils/homeMatches';
import { displayRoundLabel, sortFightCard } from '../utils/matchday';
import { knockoutDrawPendingText } from '../utils/knockoutDrawPending';
import { useCustomLock } from './useCustomLock';
import { useSortedGroups } from './useSortedGroups';
import { nflOverall, nflRecord } from '../utils/nflStandings';
import type { Match } from '../types/api';
import type { LeagueKind } from '../context/leagueKind';

const MINI_TABLE_SIZE = 5;

const dayAndMonth = (date: string) =>
  new Date(date).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });

/** De dónde salen los partidos y la tabla de la portada; `null`: la clase no tiene esta portada. */
type LeagueHomeSource = 'matchday' | 'custom' | 'groupStage' | 'official' | null;

const HOME_SOURCE: Record<LeagueKind, LeagueHomeSource> = {
  matchday: 'matchday',
  fightCard: 'matchday',
  tennisDraw: 'matchday',
  customBracket: 'custom',
  groupStage: 'groupStage',
  ownBracket: 'official',
  knockoutDraw: 'official',
  // Temporada completa: la jornada en curso y la tabla de la fase regular.
  season: 'matchday',
  grandPrix: null,
  loading: null,
  error: null,
  none: null,
  unknown: null,
  scoreboard: null,
  tournament: null,
  poker: null,
};

export interface MiniStandingRow {
  /** Nombre original del equipo: identifica la fila y su escudo. */
  team: string;
  rank: number;
  name: string;
  logo?: string | null;
  detail?: string;
  value: string;
}

export interface LeagueHomeData {
  subtitle: string;
  matches: {
    title: string;
    items: Match[];
    /**
     * Los mismos partidos con los bloques «Por jugar» y «Resultados» cambiados de sitio: con ellos
     * la portada cambia «Ver todo» por la píldora que sube el otro bloque. Sin ellos (jornada sin
     * empezar o acabada, cuadros) sigue «Ver todo».
     */
    flipped?: Match[];
    /** Jornada que enseña la portada, si cada partido se abre en Jornadas. */
    round?: string | null;
    /** Aplazados de otra jornada que se juegan con esta, con la jornada a la que pertenecen. */
    lateRounds?: Map<Match['id'], string>;
    /** Adelantados de una jornada posterior que se juegan con la actual, con su jornada. */
    earlyRounds?: Map<Match['id'], string>;
    /** Cruces de un cuadro propio jugados sin fecha, con la ronda que les hace de rótulo. */
    undatedRounds?: Map<Match['id'], string>;
    /** Página a la que lleva cada partido y su verbo para lectores de pantalla. */
    to: string;
    /** A dónde lleva «Predecir (n)», si no es a los partidos (temporada completa: también cuentan las zonas). */
    pendingTo?: string;
    action: string;
    allTo: string;
    empty: string;
    /** Lo que le falta poner a quien administra: la fecha de los cruces o los resultados. */
    manage?: string;
  };
  standings: { title: string; to: string; rows: MiniStandingRow[]; previewLimit?: number } | null;
  /** Aún falta la tabla de equipos (o los equipos de la competición personalizada). */
  loading: boolean;
}

const NO_HOME: Omit<LeagueHomeData, 'loading'> = {
  subtitle: '',
  matches: { title: '', items: [], to: '/', action: '', allTo: '/', empty: '' },
  standings: null,
};

const logosOf = (matches: Match[]) => {
  const logos: Record<string, string> = {};
  for (const match of matches) {
    const home = match.homeLogo || match.homeTeamLogo;
    const away = match.awayLogo || match.awayTeamLogo;
    if (home) logos[match.home] = home;
    if (away) logos[match.away] = away;
  }
  return logos;
};

/**
 * Título de la ronda de tenis en la portada: con el torneo delante («Masters de París · Final»). En una
 * liga de varios torneos la ronda ya lo trae («Masters de París 2026 · Final»).
 */
const tennisRoundTitle = (label: string, tournament: string | null) =>
  label.includes(' · ') || !tournament ? label : `${tournament} · ${label}`;

/**
 * Datos de la portada de una liga en cualquier formato: los partidos que tocan y una tabla corta de
 * equipos. Cada formato solo cambia de dónde salen; la portada los pinta siempre igual.
 */
export function useLeagueHomeData(): LeagueHomeData {
  const { activeGroupId } = useSession();
  const {
    leagueKind,
    activeCompetitionId,
    activeGroupCustomCompetition,
    activeGroupPicksMatches,
    activeGroupMultiCompetition,
    activeGroupSeasonPhases,
    activeCompetitionExternalId,
    activeCompetitionName,
  } = useActiveLeague();
  const { allGames: competitionGames } = useLeagueMatches();
  const format = HOME_SOURCE[leagueKind];
  const knockoutDraw = leagueKind === 'knockoutDraw';
  const nbaPlayoffs = knockoutDraw && isNbaCompetition(activeCompetitionExternalId);
  const playoffsStart = useCustomLock(nbaPlayoffs ? activeGroupId : null).state?.playoffsStart;
  const season = leagueKind === 'season';
  // En la UFC no hay tabla de equipos (los «equipos» son luchadores): su tabla es la cartelera.
  const ufc = leagueKind === 'fightCard';
  // La NFL y la NBA no dan puntos: se enseña el balance de victorias y derrotas.
  const winLoss =
    activeCompetitionExternalId === 'nfl' || isNbaRegularSeason(activeCompetitionExternalId);
  const lol = isLolCompetition(activeCompetitionExternalId);
  // En el tenis, igual: su tabla es el cuadro del torneo.
  const tennis = leagueKind === 'tennisDraw';
  // En unas eliminatorias (Champions…) la fase de liga no se pronostica: la portada enseña los cruces.
  const allGames = useMemo(
    () =>
      knockoutDraw
        ? competitionGames.filter(
            // En los playoffs de la NBA el play-in también se pronostica.
            (match) => KNOCKOUT_ROUNDS.includes(match.round) || match.round === 'playin',
          )
        : competitionGames,
    [competitionGames, knockoutDraw],
  );
  const groupId = activeGroupId ? Number(activeGroupId) : null;
  const sortedGroups = useSortedGroups();
  // Una liga que elige sus partidos o los junta de varias competiciones (también la de varios torneos de
  // tenis, que no los elige) enseña los suyos, no la jornada oficial de su competición principal.
  const ownMatches =
    format === 'matchday' &&
    (activeGroupPicksMatches || activeGroupMultiCompetition) &&
    groupId != null;
  const { data: leagueFixtures, isLoading: loadingLeagueFixtures } = useQuery({
    // Solo la jornada en curso, que es lo que enseña la portada: la temporada entera está en Jornadas.
    ...leagueCurrentRoundQuery(groupId),
    enabled: ownMatches,
  });
  const leagueGames = useMemo(
    () => (leagueFixtures ? leagueFixtures.map(fixtureAsMatch) : null),
    [leagueFixtures],
  );
  // Los partidos de otra jornada (aplazados o adelantados) que el servidor junta con la actual.
  const otherRound = useMemo(
    () =>
      leagueFixtures
        ? new Set(leagueFixtures.filter((f) => f.otherRound).map((f) => f.matchId))
        : undefined,
    [leagueFixtures],
  );

  const { data: leagueStandings, isLoading: loadingLeagueStandings } = useQuery({
    ...competitionStandingsQuery(activeCompetitionId),
    ...(activeGroupCustomCompetition && groupId != null
      ? { queryFn: () => fetchCustomStandings(groupId) }
      : {}),
    // Con partidos de varias competiciones, la tabla de una sola no dice nada de la liga.
    enabled:
      format === 'matchday' &&
      Boolean(activeCompetitionId) &&
      !activeGroupMultiCompetition &&
      !ufc &&
      !tennis,
  });
  const { data: customTeams, isLoading: loadingCustomTeams } = useQuery({
    queryKey: queryKeys.customTeams(activeGroupId),
    queryFn: () => fetchCustomTeams(groupId!),
    enabled: format === 'custom' && groupId != null,
  });

  const loading =
    loadingLeagueStandings || loadingCustomTeams || (ownMatches && loadingLeagueFixtures);

  const data = useMemo<Omit<LeagueHomeData, 'loading'>>(() => {
    const logos = logosOf(allGames);
    // Con varias tablas (grupos de la Libertadores, fases del LoL) la portada enseña una: la primera, o
    // en el LoL la fase más reciente.
    // La NFL llega por divisiones: la portada enseña los mejores balances de toda la liga.
    const tables =
      winLoss && leagueStandings?.length
        ? [{ title: null, rows: nflOverall(leagueStandings) }]
        : groupStandings(leagueStandings ?? []);
    const miniTable = lol ? tables[tables.length - 1] : tables[0];

    if (format === 'matchday') {
      // La lista propia ya es la jornada actual del servidor: lo de jornadas anteriores, aplazados.
      const games = ownMatches ? (leagueGames ?? []) : allGames;
      const current = currentRoundMatches(games, ownMatches ? otherRound : undefined);
      const round = current.round;
      // UFC: la velada en el orden de su cartelera, con la pelea estelar arriba, no por hora.
      const matches = ufc ? sortFightCard(current.matches) : current.matches;
      const label = round ? displayRoundLabel(round) : null;
      // Temporada completa: cada partido abre la fase de «Mi porra» en la que se predice.
      const phase = KNOCKOUT_ROUNDS.includes(matches[0]?.round) ? 'KNOCKOUTS' : 'MATCHDAYS';
      const seasonTo = !activeGroupSeasonPhases.includes(phase)
        ? '/prediction'
        : `/prediction?fase=${phase === 'KNOCKOUTS' ? 'eliminatorias' : 'jornadas'}`;
      return {
        subtitle: season ? 'Temporada completa' : 'Predicciones por jornada',
        matches: {
          // «Jornada 12», «Semana del 9 nov» y «Semifinales» se explican solas; las de una fecha van como
          // «Partidos del sábado 7 nov».
          title:
            !round || !label
              ? 'Partidos'
              : tennis
                ? tennisRoundTitle(label, activeCompetitionName)
                : round.startsWith('Fecha ') && label !== round
                  ? `Partidos del ${label.charAt(0).toLowerCase()}${label.slice(1)}`
                  : label,
          items: matches,
          // La velada ya va entera en el orden de su cartelera.
          flipped: ufc ? [] : current.flipped,
          lateRounds: current.lateRounds,
          earlyRounds: current.earlyRounds,
          round: season ? null : round,
          to: season ? seasonTo : '/jornadas',
          pendingTo: season ? '/prediction' : undefined,
          action: 'hacer tu predicción',
          allTo: ownMatches ? '/jornadas' : '/radar',
          empty:
            tennis && !round
              ? activeGroupMultiCompetition
                ? 'El próximo cuadro aún no está publicado.'
                : 'El cuadro aún no está publicado.'
              : ownMatches
                ? 'Esta liga aún no tiene partidos por jugar.'
                : 'No hay partidos programados.',
        },
        standings:
          !activeGroupMultiCompetition && miniTable
            ? {
                title: miniTable.title ? `Tabla · ${miniTable.title}` : 'Tabla',
                to: season ? '/bracket' : '/tabla',
                previewLimit: MINI_TABLE_SIZE,
                rows: miniTable.rows.map((team) => ({
                  team: team.teamName,
                  rank: team.rank,
                  name: team.teamName,
                  logo: team.teamLogo,
                  detail: `${team.gamesPlayed} PJ`,
                  // En la NFL y el LoL no hay puntos: se enseña el balance de victorias y derrotas.
                  value:
                    winLoss || lol ? nflRecord(team) : `${team.points} ${pointsUnit(team.points)}`,
                })),
              }
            : null,
      };
    }

    // Sin portada de partidos (Fórmula 1, sin liga o aún cargando): nada que enseñar.
    if (format === null) return NO_HOME;

    const { finished, matches } = upcomingMatches(
      allGames,
      // Unas eliminatorias se repiten cada temporada; un Mundial acabado sigue siendo el suyo.
      knockoutDraw ? undefined : Infinity,
    );
    const groupName = nextGroupName(allGames);
    // Cuadro propio sin nada que enseñar: si alguno tiene fecha, ya ha pasado y falta apuntar el resultado.
    const waiting = allGames.filter((match) => format === 'custom' && !match.finished);
    const awaitingResult = waiting.some((match) => match.date);
    const undated = waiting.length > 0 && !awaitingResult;
    let standings: LeagueHomeData['standings'] = null;

    if (format === 'groupStage' && groupName && sortedGroups[groupName]) {
      standings = {
        title: `Grupo ${groupName}`,
        to: '/grupos',
        rows: sortedGroups[groupName].map((team, index) => ({
          team: team.name,
          rank: index + 1,
          name: normalizeCountryName(team.name),
          detail: `${team.stats.mp} PJ`,
          value: `${team.stats.pts} ${pointsUnit(team.stats.pts)}`,
        })),
      };
    } else if (format === 'custom' && groupName && customTeams) {
      const table = computeCustomGroupTables(customTeams, allGames)[groupName] ?? [];
      const teamLogos = Object.fromEntries(
        customTeams.filter((team) => team.logoUrl).map((team) => [team.name, team.logoUrl]),
      );
      if (table.length > 0)
        standings = {
          title: `Grupo ${groupName}`,
          to: '/bracket?vista=grupos',
          rows: table.map((row) => ({
            team: row.team,
            rank: row.rank,
            name: row.team,
            logo: teamLogos[row.team] ?? logos[row.team],
            detail: `${row.played} PJ`,
            value: `${row.points} ${pointsUnit(row.points)}`,
          })),
        };
    } else if (format === 'official' && !knockoutDraw) {
      const swiss = computeSwissStandings(allGames);
      if (swiss.length > 0)
        standings = {
          title: 'Fase suiza',
          to: '/bracket',
          previewLimit: MINI_TABLE_SIZE,
          rows: swiss.map((row, index) => ({
            team: row.team,
            rank: index + 1,
            name: row.team,
            logo: logos[row.team],
            value: `${row.wins}-${row.losses}`,
          })),
        };
    }

    return {
      subtitle: 'Predicciones del cuadro',
      matches: {
        title: finished && matches.length > 0 ? 'Últimos resultados' : 'Próximos partidos',
        items: matches,
        undatedRounds: format === 'custom' ? undatedRoundTitles(allGames) : undefined,
        to: '/bracket',
        action: 'ver resultados',
        allTo: '/bracket',
        manage: awaitingResult ? 'Poner resultados' : undated ? 'Poner fecha' : undefined,
        // Antes del sorteo no hay cruces: se explica cuándo empiezan, no que no haya partidos. La NBA no sortea.
        empty: playoffsStart
          ? `Los playoffs empiezan el ${dayAndMonth(playoffsStart)}.`
          : knockoutDraw && !nbaPlayoffs
            ? knockoutDrawPendingText(activeCompetitionExternalId)
            : awaitingResult
              ? 'Partidos pendientes de resultado.'
              : undated
                ? 'Los cruces aún no tienen fecha.'
                : 'Aún no hay partidos programados.',
      },
      standings,
    };
  }, [
    format,
    season,
    activeGroupSeasonPhases,
    allGames,
    leagueGames,
    otherRound,
    ownMatches,
    leagueStandings,
    sortedGroups,
    customTeams,
    knockoutDraw,
    nbaPlayoffs,
    playoffsStart,
    activeGroupMultiCompetition,
    winLoss,
    lol,
    tennis,
    activeCompetitionName,
    activeCompetitionExternalId,
    ufc,
  ]);

  return useMemo(() => ({ ...data, loading }), [data, loading]);
}
