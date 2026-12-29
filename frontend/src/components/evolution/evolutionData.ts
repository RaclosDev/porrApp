import type { LeaderboardRow } from '../../hooks/useLeaderboard';
import type { LeagueKind } from '../../context/leagueKind';
import type { KnockoutRound, KnockoutTie } from '../../services/api';
import type { Match, SeasonPhase, TournamentRounds } from '../../types/api';
import { knockoutRoundTitle } from '../../utils/knockoutDraw';
import { isSeriesRound } from '../../utils/nbaPlayoffs';
import {
  BRACKET_ROUNDS,
  WORLD_CUP_2026_FORMAT,
  playsRound,
  roundsOf,
} from '../../utils/firstKnockoutRound';
import {
  customRoundNumber,
  getCustomRoundShortTitle,
  getCustomRoundTitle,
  getTotalRounds,
} from '../../utils/customBracket';

/** Punto del eje X: una ronda o un partido de eliminatoria. */
export interface ChartStage {
  key: string;
  label: string;
  roundName: string;
  showLabel: boolean;
  isRoundBoundary: boolean;
  matchTitle?: string | null;
  matchTime?: string | null;
  /** Campo de ParticipantScore con los puntos de la ronda. */
  prop?: StagePointsKey;
  home?: string;
  away?: string;
  /**
   * Puesto del partido en un cuadro que empieza en dieciseisavos (0-31): un torneo que empieza más
   * tarde se salta los primeros.
   */
  mIdx?: number;
  /** Cuadro propio o sorteado: cruces cuyos puntos se suman en este punto. */
  gameIds?: Match['id'][];
}

/** Serie de un participante en el gráfico. */
export interface ChartUser {
  key: number | string;
  name: string;
  isMe: boolean;
  color: string;
  pointsEvolution: number[];
  rankEvolution: number[];
  totalPoints: number;
}

export interface EvolutionChartProps {
  validResults: LeaderboardRow[];
  userName: string;
  allGames: Match[];
  /** Liga cuyo registro de puntos se pide al cambiar a la escala por partidos. */
  groupId?: number | string | null;
  /** Rondas del torneo con grupos de la liga; sin el dato, las del Mundial 2026. */
  tournament?: TournamentRounds | null;
  leagueKind?: LeagueKind;
  /** «Solo eliminatorias» de un torneo con grupos: la gráfica empieza en su primera ronda. */
  knockoutsOnly?: boolean;
  /** Temporada completa: las fases que juega la liga. */
  seasonPhases?: readonly SeasonPhase[];
}

/** Eliminatorias sorteadas ronda a ronda (Champions, Copa, playoffs de la NBA), solas o en una temporada completa. */
export interface DrawnBracket {
  rounds: KnockoutRound[];
  /** Fases de la temporada completa; sin ellas, la liga solo juega las eliminatorias. */
  seasonPhases?: readonly SeasonPhase[];
}

/** Campos de ParticipantScore con los puntos de cada ronda. */
type StagePointsKey = 'r1' | 'r32' | 'r16' | 'qf' | 'sf' | 'finals' | 'scorer';

const STAGES: { key: string; label: string; prop: StagePointsKey }[] = [
  { key: 'r1', label: 'F.Grupos', prop: 'r1' },
  { key: 'r32', label: 'Dieciseisavos', prop: 'r32' },
  { key: 'r16', label: 'Octavos', prop: 'r16' },
  { key: 'qf', label: 'Cuartos', prop: 'qf' },
  { key: 'sf', label: 'Semis', prop: 'sf' },
  { key: 'finals', label: 'Finales', prop: 'finals' },
  { key: 'total', label: 'Total', prop: 'scorer' },
];

const PALETTE = [
  '#0b5f74',
  '#92400e',
  '#b91c1c',
  '#166534',
  '#1d4ed8',
  '#7e22ce',
  '#854d0e',
  '#9a3412',
  '#9f1239',
  '#115e59',
  '#075985',
  '#6b21a8',
  '#9d174d',
  '#3f6212',
  '#1e40af',
  '#4338ca',
  '#713f12',
  '#991b1b',
];

export type TimeScale = 'rounds' | 'matches';

/** Participantes visibles en el gráfico, por clave de fila. */
export type Selection = Record<string, boolean>;

/** Último partido de cada ronda de eliminatorias -> rondas ya cerradas tras él. */
const ROUNDS_CLOSED_AFTER_MATCH: Record<number, StagePointsKey[]> = {
  15: ['r1', 'r32'],
  23: ['r1', 'r32', 'r16'],
  27: ['r1', 'r32', 'r16', 'qf'],
  29: ['r1', 'r32', 'r16', 'qf', 'sf'],
  31: ['r1', 'r32', 'r16', 'qf', 'sf', 'finals'],
};

/** Partidos de un cuadro que empieza en dieciseisavos antes de la primera ronda del torneo. */
const matchesBefore = (tournament: TournamentRounds): number =>
  BRACKET_ROUNDS.slice(0, BRACKET_ROUNDS.length - roundsOf(tournament).length).reduce(
    (matches, _round, index) => matches + (16 >> index),
    0,
  );

/** Puesto del último partido del torneo: la final va tras el tercer puesto, si se juega. */
const lastMatchOf = (tournament: TournamentRounds): number =>
  tournament.thirdPlaceMatch ? 31 : 30;

/** Cruces jugados de un cuadro propio, por ronda y fecha. */
const playedCustomTies = (games: Match[]): Match[] =>
  games
    .filter((game) => customRoundNumber(game) != null && game.away_team_id && game.finished)
    .sort(
      (a, b) =>
        customRoundNumber(a)! - customRoundNumber(b)! ||
        (a.date ?? '').localeCompare(b.date ?? '') ||
        a.id - b.id,
    );

/** Eje de un cuadro propio: sus grupos, si los tiene, y sus rondas (o cruces) ya jugadas. */
function customStages(timeScale: TimeScale, games: Match[]): ChartStage[] {
  const total = getTotalRounds(games.filter((game) => customRoundNumber(game) === 1).length);
  const stage = (round: number, ties: Match[]): ChartStage => ({
    key: `bracket-${round}`,
    label: getCustomRoundShortTitle(round - 1, total),
    roundName: getCustomRoundTitle(round - 1, total),
    showLabel: true,
    isRoundBoundary: true,
    gameIds: ties.map((tie) => tie.id),
  });
  const ties = playedCustomTies(games);
  const rounds = [...new Set(ties.map((tie) => customRoundNumber(tie)!))];
  const stages: ChartStage[] = games.some((game) => game.round === 'group')
    ? [{ ...stage(1, []), key: 'r1', label: 'Grupos', roundName: 'Fase de Grupos' }]
    : [];
  for (const round of rounds) {
    const own = ties.filter((tie) => customRoundNumber(tie) === round);
    if (timeScale === 'rounds') stages.push(stage(round, own));
    else
      own.forEach((tie, index) =>
        stages.push({
          ...stage(round, [tie]),
          key: `tie-${tie.id}`,
          showLabel: index === Math.floor((own.length - 1) / 2),
          isRoundBoundary: index === own.length - 1,
          matchTitle: `${tie.home} vs ${tie.away}`,
        }),
      );
  }
  return stages.length ? stages : [stage(1, [])];
}

const OFFICIAL_ROUNDS = [...BRACKET_ROUNDS, 'final'];

/**
 * Cuadro fijo de un torneo oficial (Worlds de LoL): puntúa como uno propio, así que sus rondas se
 * numeran igual desde la primera que juega. Los grupos solo cuentan si dan puntos, como en la tabla.
 */
export function asCustomBracket(games: Match[], rows: LeaderboardRow[]): Match[] {
  const first = OFFICIAL_ROUNDS.findIndex((round) => games.some((game) => game.round === round));
  const scoresGroups = rows.some((row) => Number(row.points.r1) > 0);
  return games.flatMap((game) => {
    const round = OFFICIAL_ROUNDS.indexOf(game.round);
    if (round >= 0) return [{ ...game, round: `bracket-${round - first + 1}` }];
    return game.round === 'group' && scoresGroups ? [game] : [];
  });
}

/** Cruce de una ronda sorteada al que se apuntan sus puntos: el id de su primer partido. */
const tieId = (tie: KnockoutTie): Match['id'] => tie.matchIds[0];
const decidedTies = (round: KnockoutRound): KnockoutTie[] =>
  round.ties.filter((tie) => tie.winner && tie.matchIds.length > 0);

/** Puntos de cada cruce sorteado. El registro nombra la ronda y el equipo; `null` si falta alguno. */
function drawnGains(row: LeaderboardRow, rounds: KnockoutRound[]): Map<Match['id'], number> | null {
  const gained = new Map<Match['id'], number>();
  let known = 0;
  for (const entry of row.points.log ?? []) {
    if (entry.stage !== 'cuadro') continue;
    const [, champion, title, winner, exact] =
      /^(?:Campeón acertado: (.+)|(.+?): (?:acertado que (?:pasa|gana) (.+)|serie exacta, (.+) gana \d+-\d+))$/.exec(
        entry.msg ?? '',
      ) ?? [];
    const team = champion ?? winner ?? exact;
    const tie = rounds
      .filter((round) =>
        champion
          ? round.round === 'final'
          : knockoutRoundTitle(round.round, isSeriesRound(round)) === title,
      )
      .flatMap(decidedTies)
      .find((candidate) => candidate.winner === team);
    if (!tie) return null;
    const amount = Number(entry.amount) || 0;
    gained.set(tieId(tie), (gained.get(tieId(tie)) ?? 0) + amount);
    known += amount;
  }
  return known === (Number(row.points.r32) || 0) ? gained : null;
}

/** Eje de unas eliminatorias sorteadas: la fase regular, si puntúa, y las rondas (o cruces) ya decididas. */
function drawnStages(
  timeScale: TimeScale,
  rows: LeaderboardRow[],
  games: Match[],
  { rounds, seasonPhases }: DrawnBracket,
): ChartStage[] {
  const stage = (key: string, label: string, roundName = label): ChartStage => ({
    key,
    label,
    roundName,
    showLabel: true,
    isRoundBoundary: true,
    gameIds: [],
  });
  const stages: ChartStage[] = seasonPhases?.some((phase) => phase !== 'KNOCKOUTS')
    ? [stage('regular', 'Fase regular')]
    : [];
  const ofRound = (round: KnockoutRound) =>
    stage(
      round.round,
      knockoutRoundTitle(round.round, isSeriesRound(round), true),
      knockoutRoundTitle(round.round, isSeriesRound(round)),
    );
  // Sin saber de qué ronda es cada punto no se nombra ninguna.
  if (rows.some((row) => !drawnGains(row, rounds)))
    return [...stages, stage('knockouts', 'Eliminatorias')];
  const dates = new Map(games.map((game) => [game.id, game.date ?? '']));
  const lastDate = (tie: KnockoutTie) =>
    tie.matchIds.reduce((last, id) => {
      const date = dates.get(id) ?? '';
      return date > last ? date : last;
    }, '');
  for (const round of rounds) {
    const ties = decidedTies(round).sort((a, b) => lastDate(a).localeCompare(lastDate(b)));
    if (!ties.length) continue;
    if (timeScale === 'rounds') stages.push({ ...ofRound(round), gameIds: ties.map(tieId) });
    else
      ties.forEach((tie, index) =>
        stages.push({
          ...ofRound(round),
          key: `tie-${tieId(tie)}`,
          gameIds: [tieId(tie)],
          showLabel: index === Math.floor((ties.length - 1) / 2),
          isRoundBoundary: index === ties.length - 1,
          matchTitle: `${tie.home} vs ${tie.away}`,
        }),
      );
  }
  if (stages.length) return stages;
  return [rounds[0] ? ofRound(rounds[0]) : stage('knockouts', 'Eliminatorias')];
}

/** Puntos acumulados en unas eliminatorias sorteadas, desde lo ganado en la fase regular. */
function drawnPoints(row: LeaderboardRow, stages: ChartStage[], { rounds }: DrawnBracket) {
  const gained = drawnGains(row, rounds) ?? new Map<Match['id'], number>();
  const regular = (Number(row.points.standings) || 0) + (Number(row.points.matchPoints) || 0);
  return accumulate(row, stages, regular, gained);
}

/** Suma en cada punto del eje lo ganado en sus cruces. */
function accumulate(
  row: LeaderboardRow,
  stages: ChartStage[],
  start: number,
  gained: Map<Match['id'], number>,
): number[] {
  let sum = start;
  const points = stages.map((stage) => {
    for (const id of stage.gameIds ?? []) sum += gained.get(id) ?? 0;
    return sum;
  });
  // El último punto es siempre el de la clasificación, también mientras llega el registro.
  points[points.length - 1] = Number(row.points.total) || 0;
  return points;
}

/**
 * Puntos acumulados en un cuadro propio. El registro no dice la ronda, pero va en orden: el segundo
 * «Ganador acertado» de un equipo es el de su segundo cruce ganado.
 */
function customPoints(row: LeaderboardRow, stages: ChartStage[], games: Match[]): number[] {
  const ties = playedCustomTies(games);
  const gained = new Map<Match['id'], number>();
  const seen: Record<string, number> = {};
  for (const entry of row.points.log ?? []) {
    const [, kind, team] = /^(Ganador|Subcampeón) acertado: (.+)$/.exec(entry.msg ?? '') ?? [];
    if (!kind) continue;
    let tie = ties[ties.length - 1];
    if (kind === 'Ganador') {
      const nth = seen[team] ?? 0;
      seen[team] = nth + 1;
      tie = ties.filter((candidate) => candidate.winner === team)[nth];
    }
    if (tie) gained.set(tie.id, (gained.get(tie.id) ?? 0) + (Number(entry.amount) || 0));
  }
  return accumulate(row, stages, Number(row.points.r1) || 0, gained);
}

interface EvolutionData {
  users: ChartUser[];
  yMin: number;
  yMax: number;
  yGridLines: number[];
  maxRank: number;
}

/**
 * Puntos del eje X: por rondas o partido a partido. Nunca incluye un punto
 * inicial vacío y termina en la última ronda o partido ya disputado.
 */
export function buildStages(
  timeScale: TimeScale,
  validResults: LeaderboardRow[],
  allGames: Match[],
  tournament: TournamentRounds = WORLD_CUP_2026_FORMAT,
  drawn?: DrawnBracket | null,
  knockoutsOnly = false,
): ChartStage[] {
  if (drawn) return drawnStages(timeScale, validResults, allGames, drawn);
  if (allGames?.some((game) => customRoundNumber(game) != null))
    return customStages(timeScale, allGames);
  if (timeScale === 'rounds') {
    const allRounds = STAGES.filter(
      (st) => playsRound(tournament, st.key) && !(knockoutsOnly && st.key === 'r1'),
    ).map((st) => ({
      ...st,
      showLabel: true,
      roundName:
        st.label === 'F.Grupos'
          ? 'Fase de Grupos'
          : st.label === 'Dieciseisavos'
            ? '1/16 de Final'
            : st.label === 'Octavos'
              ? 'Octavos de Final'
              : st.label,
      matchTitle: null,
      matchTime: null,
      isRoundBoundary: true,
    }));
    if (!validResults || validResults.length === 0) return allRounds.slice(0, 1);

    let lastPlayedIdx = 0; // La primera por defecto
    allRounds.forEach((st, idx) => {
      if (idx === 0) return;
      const hasPts = validResults.some((r) => Number(r.points[st.prop]) > 0);
      let hasMatches = false;
      if (allGames && allGames.length > 0) {
        if (st.key === 'r32' || st.key === 'r16') {
          hasMatches = allGames.some(
            (g) =>
              (g.round === 'r32' || g.round === 'r16' || g.round === '32' || g.round === '16') &&
              (g.finished || g.winner || g.home_score != null),
          );
        } else if (st.key === 'qf') {
          hasMatches = allGames.some(
            (g) =>
              (g.round === 'qf' || g.round === 'quarter') &&
              (g.finished || g.winner || g.home_score != null),
          );
        } else if (st.key === 'sf') {
          hasMatches = allGames.some(
            (g) =>
              (g.round === 'sf' || g.round === 'semi') &&
              (g.finished || g.winner || g.home_score != null),
          );
        } else if (st.key === 'finals' || st.key === 'total') {
          hasMatches = allGames.some(
            (g) =>
              (g.round === 'final' || g.round === 'third') &&
              (g.finished || g.winner || g.home_score != null),
          );
        }
      }
      if (hasPts || hasMatches) lastPlayedIdx = idx;
    });

    // El eje termina en el último dato disputado.
    const limitIdx = Math.min(Math.max(lastPlayedIdx + 1, 1), allRounds.length);
    return allRounds.slice(0, limitIdx);
  }

  // Partido a partido: empieza en Grupos, sin punto inicial.
  const groups: ChartStage[] = [
    {
      key: 'r1',
      label: 'Grupos',
      roundName: 'Fase de Grupos',
      showLabel: true,
      isRoundBoundary: true,
      matchTitle: 'Puntuación tras Fase de Grupos',
      matchTime: '',
    },
  ];
  const list = knockoutsOnly ? [] : groups;

  const ko = (allGames || [])
    .filter((g) => g && g.round !== 'group' && g.round !== 'r1')
    .sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());

  // Último partido de eliminatoria jugado, sin mirar las fechas.
  let lastPlayedKoIdx = -1;
  const maxKo = Math.max(ko.length, 32);
  for (let i = 0; i < maxKo; i++) {
    if (i >= ko.length) break;
    const g = ko[i];
    const isPlayed = g.finished || g.winner || g.home_score != null;
    if (isPlayed) {
      lastPlayedKoIdx = i;
    }
  }

  // Los partidos se cuentan desde su puesto en un cuadro de dieciseisavos.
  const skipped = matchesBefore(tournament);
  const lastMatch = lastMatchOf(tournament);
  const playedKo = Math.max(lastPlayedKoIdx + 1, 0);
  const limitKo = playedKo + skipped;

  for (let i = skipped; i < limitKo; i++) {
    if (i - skipped >= ko.length) break;
    const g = ko[i - skipped];

    let realRoundName = '1/16 de Final';
    let shortLabel = '1/16';
    if (i >= 30) {
      realRoundName = 'Final / 3er Puesto';
      shortLabel = 'Finales';
    } else if (i >= 28) {
      realRoundName = 'Semifinales';
      shortLabel = 'Semis';
    } else if (i >= 24) {
      realRoundName = 'Cuartos de Final';
      shortLabel = 'Cuartos';
    } else if (i >= 16) {
      realRoundName = 'Octavos de Final';
      shortLabel = 'Octavos';
    }

    let showLabel = false;
    let isBoundary = false;

    if (i < 16) {
      const spanEnd = Math.min(limitKo, 16);
      if (i === Math.floor((spanEnd - 1) / 2)) showLabel = true;
      if (i === 15) isBoundary = true;
    } else if (i < 24) {
      const spanEnd = Math.min(limitKo, 24);
      if (i === 16 + Math.floor((spanEnd - 17) / 2)) showLabel = true;
      if (i === 23) isBoundary = true;
    } else if (i < 28) {
      const spanEnd = Math.min(limitKo, 28);
      if (i === 24 + Math.floor((spanEnd - 25) / 2)) showLabel = true;
      if (i === 27) isBoundary = true;
    } else if (i < 30) {
      const spanEnd = Math.min(limitKo, 30);
      if (i === 28 + Math.floor((spanEnd - 29) / 2)) showLabel = true;
      if (i === 29) isBoundary = true;
    } else {
      const spanEnd = Math.min(limitKo, lastMatch + 1);
      if (i === 30 + Math.floor((spanEnd - 31) / 2)) showLabel = true;
      if (i === lastMatch) isBoundary = true;
    }

    const home = g.home || 'Por definir';
    const away = g.away || 'Por definir';
    const timeStr = g.date
      ? new Date(g.date).toLocaleDateString('es-ES', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';

    list.push({
      key: `ko-${i}`,
      label: shortLabel,
      roundName: realRoundName,
      showLabel: showLabel,
      isRoundBoundary: isBoundary,
      matchTitle: `${home} vs ${away}`,
      matchTime: timeStr,
      home: home,
      away: away,
      mIdx: i,
    });
  }

  // El punto Total solo aparece con todos los partidos de eliminatoria jugados.
  if (limitKo > lastMatch) {
    list.push({
      key: 'total',
      label: 'Total',
      roundName: 'Clasificación Final',
      showLabel: true,
      isRoundBoundary: true,
      matchTitle: 'Clasificación Final',
      matchTime: '',
    });
  }
  return list;
}

/**
 * Puntos acumulados y posición de cada participante en cada punto del eje,
 * con la escala Y ajustada a los participantes seleccionados.
 */
export function buildEvolution(
  validResults: LeaderboardRow[],
  userName: string,
  timeScale: TimeScale,
  activeStages: ChartStage[],
  selectedUsers: Record<string, boolean>,
  allGames: Match[] = [],
  drawn?: DrawnBracket | null,
): EvolutionData {
  if (!validResults || validResults.length === 0)
    return { users: [], yMin: 0, yMax: 100, yGridLines: [0, 25, 50, 75, 100], maxRank: 1 };

  const usersMap: Record<string, ChartUser> = {};
  validResults.forEach((r, idx) => {
    usersMap[r.key] = {
      key: r.key,
      name: r.name,
      isMe: r.name === userName,
      // En oscuro las tintas del papel se aclaran para leerse sobre el fondo.
      color: `color-mix(in oklab, ${PALETTE[idx % PALETTE.length]} var(--series-mix, 100%), white)`,
      pointsEvolution: [],
      rankEvolution: [],
      totalPoints: Number(r.points?.total) || 0,
    };
  });

  if (activeStages.some((stage) => stage.gameIds)) {
    validResults.forEach((r) => {
      usersMap[r.key].pointsEvolution = drawn
        ? drawnPoints(r, activeStages, drawn)
        : customPoints(r, activeStages, allGames);
    });
  } else if (timeScale === 'rounds') {
    validResults.forEach((r) => {
      let cum = 0;
      const ptsList: number[] = [];
      activeStages.forEach((st) => {
        if (st.key === 'total') {
          cum = Number(r.points.total) || 0;
        } else if (st.prop) {
          cum += Number(r.points[st.prop]) || 0;
        }
        ptsList.push(cum);
      });
      while (ptsList.length < activeStages.length) {
        ptsList.push(ptsList[ptsList.length - 1] || 0);
      }
      usersMap[r.key].pointsEvolution = ptsList;
    });
  } else {
    validResults.forEach((r) => {
      let currentKoCum = Number(r.points.r1) || 0;
      const ptsList = activeStages[0]?.key === 'r1' ? [currentKoCum] : [];

      const koStages = activeStages.filter((st) => st.key !== 'r1' && st.key !== 'total');
      const logs = (r.points.log || []).map((l) => ({ ...l, used: false }));

      koStages.forEach((st) => {
        const mIdx = st.mIdx ?? 0;
        let stageType = 'r32';
        if (mIdx >= 30) stageType = 'finals';
        else if (mIdx >= 28) stageType = 'sf';
        else if (mIdx >= 24) stageType = 'qf';
        else if (mIdx >= 16) stageType = 'r16';

        logs.forEach((l) => {
          if (!l.used && l.stage === stageType && l.msg) {
            const msgLow = l.msg.toLowerCase();
            const hLow = (st.home || '').toLowerCase();
            const aLow = (st.away || '').toLowerCase();
            if (
              (hLow && hLow !== 'por definir' && msgLow.includes(hLow)) ||
              (aLow && aLow !== 'por definir' && msgLow.includes(aLow))
            ) {
              l.used = true;
              currentKoCum += Number(l.amount) || 0;
            }
          }
        });

        // Al cerrar cada ronda, se cuadra con el total oficial de las rondas jugadas.
        const closedRounds = ROUNDS_CLOSED_AFTER_MATCH[mIdx];
        if (closedRounds) {
          currentKoCum = closedRounds.reduce((sum, key) => sum + (Number(r.points[key]) || 0), 0);
        }

        ptsList.push(currentKoCum);
      });

      if (activeStages[activeStages.length - 1]?.key === 'total') {
        ptsList.push(Number(r.points.total) || 0);
      }

      while (ptsList.length < activeStages.length) {
        ptsList.push(ptsList[ptsList.length - 1] || 0);
      }

      usersMap[r.key].pointsEvolution = ptsList;
    });
  }

  let maxRk = 1;
  const numStages = activeStages.length;
  for (let i = 0; i < numStages; i++) {
    const stageSorted = [...validResults].sort((a, b) => {
      const ptsA = usersMap[a.key].pointsEvolution[i] || 0;
      const ptsB = usersMap[b.key].pointsEvolution[i] || 0;
      if (ptsB !== ptsA) return ptsB - ptsA;
      return (b.points.total || 0) - (a.points.total || 0);
    });

    let currentRank = 1;
    let prevPts: number | null = null;
    stageSorted.forEach((r) => {
      const pts = usersMap[r.key].pointsEvolution[i] || 0;
      if (prevPts !== null && pts !== prevPts) {
        currentRank++;
      }
      usersMap[r.key].rankEvolution[i] = currentRank;
      prevPts = pts;
      if (currentRank > maxRk) maxRk = currentRank;
    });
  }

  // Escala Y solo con los participantes seleccionados.
  let minPts = Infinity;
  let maxPts = -Infinity;
  const anySelected = Object.values(selectedUsers).some(Boolean);

  Object.values(usersMap).forEach((u) => {
    if (anySelected && !selectedUsers[u.key]) return;
    u.pointsEvolution.forEach((pts) => {
      if (pts < minPts) minPts = pts;
      if (pts > maxPts) maxPts = pts;
    });
  });

  if (minPts === Infinity || maxPts === -Infinity) {
    minPts = 0;
    maxPts = 100;
  }

  const rawRange = Math.max(maxPts - minPts, 10);
  let step: number;
  if (rawRange <= 20) step = 5;
  else if (rawRange <= 50) step = 10;
  else if (rawRange <= 120) step = 25;
  else if (rawRange <= 250) step = 50;
  else if (rawRange <= 600) step = 100;
  else step = 200;

  const yMin = Math.floor(minPts / step) * step;
  let yMax = Math.ceil(maxPts / step) * step;
  if (yMax <= yMin) yMax = yMin + step;

  const yGridLines: number[] = [];
  for (let v = yMin; v <= yMax; v += step) {
    yGridLines.push(v);
  }

  return {
    users: Object.values(usersMap),
    yMin,
    yMax,
    yGridLines,
    maxRank: Math.max(maxRk, 2),
  };
}
