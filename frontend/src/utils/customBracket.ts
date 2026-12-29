import type { Match, MatchRadar } from '../types/api';

export type CustomPair = [string, string | null];

export interface CustomBracketMatchSlot {
  home: string | null;
  away: string | null;
  homePlaceholder: string;
  awayPlaceholder: string;
  isBye: boolean;
}

interface CustomBracketDisplayRound {
  roundIndex: number;
  title: string;
  matches: CustomBracketMatchSlot[];
}

export function pairWinners(pairs: CustomPair[], picks: string[]): string[] | null {
  const winners: string[] = [];
  for (let index = 0; index < pairs.length; index++) {
    const [home, away] = pairs[index];
    const pick = picks[index] || (!away ? home : '');
    if (pick !== home && pick !== away) return null;
    winners.push(pick);
  }
  return winners;
}

/** Lo que se lee donde iría el rival de un equipo que no juega la ronda. */
export const BYE_LABEL = 'Pasa directo';

/**
 * Texto del hueco que espera al ganador de un cruce anterior. Nombra la ronda de la que viene
 * cuando es reconocible ("Ganador semifinal 1"); en rondas más tempranas, el número del cruce.
 */
export function winnerPlaceholder(matchNumber: number, previousMatches: number): string {
  if (previousMatches === 2) return `Ganador semifinal ${matchNumber}`;
  if (previousMatches === 3 || previousMatches === 4) return `Ganador cuartos ${matchNumber}`;
  if (previousMatches > 4 && previousMatches <= 8) return `Ganador octavos ${matchNumber}`;
  return `Ganador C${matchNumber}`;
}

export function getCustomRoundTitle(roundIndex: number, totalRounds: number): string {
  const distance = totalRounds - 1 - roundIndex;
  switch (distance) {
    case 0:
      return 'Final';
    case 1:
      return 'Semifinales';
    case 2:
      return 'Cuartos de final';
    case 3:
      return 'Octavos de final';
    case 4:
      return 'Dieciseisavos de final';
    default:
      return `Ronda ${roundIndex + 1}`;
  }
}

export function getTotalRounds(firstRoundCount: number): number {
  if (firstRoundCount <= 0) return 0;
  let count = firstRoundCount;
  let total = 0;
  while (count > 0) {
    total++;
    if (count === 1) break;
    count = Math.ceil(count / 2);
  }
  return total;
}

/**
 * Calcula todas las rondas de un cuadro eliminatorio desde los cruces de la primera ronda
 * hasta la final, rellenando con nombres reales o descripciones según las elecciones.
 */
export function computeCustomBracketRounds(
  firstRound: CustomPair[],
  picks: string[][],
): CustomBracketDisplayRound[] {
  if (!firstRound.length) return [];

  const totalRounds = getTotalRounds(firstRound.length);
  const result: CustomBracketDisplayRound[] = [];
  let currentPairs: (string | null)[][] = firstRound.map(([h, a]) => [h, a]);
  let previousCount = 0;

  for (let roundIndex = 0; roundIndex < totalRounds; roundIndex++) {
    const title = getCustomRoundTitle(roundIndex, totalRounds);
    const roundPicks = picks[roundIndex] ?? [];
    const matches: CustomBracketMatchSlot[] = [];
    const resolvedWinners: (string | null)[] = [];

    for (let m = 0; m < currentPairs.length; m++) {
      const [h, a] = currentPairs[m];
      // Con un número impar de cruces, el último de la ronda siguiente no tiene rival.
      const isBye =
        a === null && (roundIndex === 0 ? firstRound[m]?.[1] === null : m * 2 + 1 >= previousCount);
      const homePlaceholder =
        h || (roundIndex === 0 ? 'Equipo' : winnerPlaceholder(m * 2 + 1, previousCount));
      const awayPlaceholder =
        a ||
        (isBye
          ? BYE_LABEL
          : roundIndex === 0
            ? 'Equipo'
            : winnerPlaceholder(m * 2 + 2, previousCount));

      matches.push({
        home: h,
        away: a,
        homePlaceholder,
        awayPlaceholder,
        isBye,
      });

      // Ganador de este cruce
      if (isBye && h) {
        resolvedWinners.push(h);
      } else {
        const pick = roundPicks[m];
        if (pick && (pick === h || pick === a)) {
          resolvedWinners.push(pick);
        } else {
          resolvedWinners.push(null);
        }
      }
    }

    result.push({ roundIndex, title, matches });

    // Preparar parejas de la siguiente ronda
    if (roundIndex < totalRounds - 1) {
      const nextPairs: (string | null)[][] = [];
      for (let slot = 0; slot < resolvedWinners.length; slot += 2) {
        const homeWinner = resolvedWinners[slot] ?? null;
        const awayWinner =
          slot + 1 < resolvedWinners.length ? (resolvedWinners[slot + 1] ?? null) : null;
        nextPairs.push([homeWinner, awayWinner]);
      }
      previousCount = currentPairs.length;
      currentPairs = nextPairs;
    }
  }

  return result;
}

interface CustomGroupRow {
  /** Puesto; los empatados en todo comparten el suyo, porque el servidor no puntúa ningún orden entre ellos. */
  rank: number;
  team: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

/**
 * Clasificación de cada grupo con sus partidos terminados. Desempata como el backend al puntuar:
 * puntos, diferencia de goles, goles a favor y nombre.
 */
export function computeCustomGroupTables(
  teams: { name: string; groupName: string | null }[],
  matches: Match[],
): Record<string, CustomGroupRow[]> {
  const rows: Record<string, Record<string, CustomGroupRow>> = {};
  for (const team of teams) {
    if (!team.groupName) continue;
    (rows[team.groupName] ??= {})[team.name] = {
      rank: 0,
      team: team.name,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      points: 0,
    };
  }
  for (const match of matches) {
    if (match.round !== 'group' || !match.groupName || !match.finished) continue;
    if (match.homeScore == null || match.awayScore == null) continue;
    const home = rows[match.groupName]?.[match.home];
    const away = rows[match.groupName]?.[match.away];
    if (!home || !away) continue;
    const sides: [CustomGroupRow, number, number][] = [
      [home, match.homeScore, match.awayScore],
      [away, match.awayScore, match.homeScore],
    ];
    for (const [row, scored, conceded] of sides) {
      row.played++;
      row.goalsFor += scored;
      row.goalsAgainst += conceded;
      if (scored > conceded) {
        row.won++;
        row.points += 3;
      } else if (scored === conceded) {
        row.drawn++;
        row.points += 1;
      } else {
        row.lost++;
      }
    }
  }
  const result: Record<string, CustomGroupRow[]> = {};
  for (const group of Object.keys(rows).sort((a, b) => a.localeCompare(b, 'es'))) {
    result[group] = Object.values(rows[group]).sort(
      (left, right) =>
        right.points - left.points ||
        right.goalsFor - right.goalsAgainst - (left.goalsFor - left.goalsAgainst) ||
        right.goalsFor - left.goalsFor ||
        left.team.localeCompare(right.team),
    );
    result[group].forEach((row, index, table) => {
      const above = table[index - 1];
      const tied =
        above?.points === row.points &&
        above.goalsFor === row.goalsFor &&
        above.goalsAgainst === row.goalsAgainst;
      row.rank = tied ? above.rank : index + 1;
    });
  }
  return result;
}

/**
 * Quiénes pasarían del grupo, por orden, si se corrige un resultado con los cruces ya creados; null si pasan
 * los mismos y en los mismos puestos.
 */
export function qualifierChanges(
  teams: { name: string; groupName: string | null }[],
  matches: Match[],
  edited: Match,
  homeScore: number,
  awayScore: number,
): string[] | null {
  const group = edited.groupName;
  if (edited.round !== 'group' || !group || !edited.finished) return null;
  const inBracket = new Set(
    matches
      .filter((match) => match.round === 'bracket-1')
      .flatMap((match) => (match.away_team_id ? [match.home, match.away] : [match.home])),
  );
  const members = teams.filter((team) => team.groupName === group);
  const places = members.filter((team) => inBracket.has(team.name)).length;
  const passing = (list: Match[]) =>
    (computeCustomGroupTables(members, list)[group] ?? []).slice(0, places).map((row) => row.team);
  const before = passing(matches);
  const after = passing(
    matches.map((match) => (match.id === edited.id ? { ...match, homeScore, awayScore } : match)),
  );
  return after.some((team, index) => team !== before[index]) ? after : null;
}

export interface CustomResultSlot {
  match: Match | null;
  home: string | null;
  away: string | null;
  homePlaceholder: string;
  awayPlaceholder: string;
  isBye: boolean;
}

export interface CustomResultRound {
  roundIndex: number;
  title: string;
  slots: CustomResultSlot[];
  /** Algún cruce junta equipos que no se encontraban en el cuadro. */
  offBracket?: boolean;
}

/** Ronda del cuadro de un partido, desde 1; null si no es un cruce de un cuadro propio. */
export function customRoundNumber(match: Match): number | null {
  const found = /^bracket-(\d+)$/.exec(match.round ?? '');
  return found ? Number(found[1]) : null;
}

/** Ganador real de un cruce: el que marca el resultado o el que pasa por descanso. */
export function customMatchWinner(match: Match): string | null {
  if (!match.away_team_id) return match.home;
  return match.finished ? match.winner : null;
}

/**
 * Pone cada cruce creado en el hueco del que salen sus equipos, sin depender del orden de alta. Los
 * que mezclan parejas del cuadro ocupan los huecos que sobren.
 */
function placeCreated(created: Match[], previousWinners: (string | null)[], count: number) {
  const placed = Array.from({ length: count }, (): Match | null => null);
  const slotOf = (team: string) => Math.floor(previousWinners.indexOf(team) / 2);
  const loose = created.filter((match) => {
    const teams = match.away_team_id ? [match.home, match.away] : [match.home];
    const slots = new Set(teams.map(slotOf).filter((slot) => slot >= 0));
    const [slot] = slots;
    if (slots.size !== 1 || placed[slot]) return true;
    placed[slot] = match;
    return false;
  });
  const touched = new Set(loose.flatMap((match) => [slotOf(match.home), slotOf(match.away)]));
  for (const match of loose) {
    const own = placed.findIndex((taken, slot) => !taken && touched.has(slot));
    const slot = own >= 0 ? own : placed.indexOf(null);
    if (slot >= 0) placed[slot] = match;
    else placed.push(match);
  }
  return { placed, offBracket: loose.length > 0 };
}

/**
 * Cuadro real de la competición: los cruces que ha creado el administrador en cada ronda y, en las
 * rondas que aún no ha creado, los huecos que dejan los ganadores de la anterior.
 */
export function computeCustomResultRounds(matches: Match[]): CustomResultRound[] {
  const byRound = new Map<number, Match[]>();
  for (const match of matches) {
    const round = customRoundNumber(match);
    if (round == null) continue;
    const list = byRound.get(round) ?? [];
    list.push(match);
    byRound.set(round, list);
  }
  const firstRound = byRound.get(1) ?? [];
  if (!firstRound.length) return [];

  const totalRounds = Math.max(getTotalRounds(firstRound.length), ...byRound.keys());
  const result: CustomResultRound[] = [];
  let previousWinners: (string | null)[] = [];

  for (let roundIndex = 0; roundIndex < totalRounds; roundIndex++) {
    const created = [...(byRound.get(roundIndex + 1) ?? [])].sort((a, b) => a.id - b.id);
    const isFirst = roundIndex === 0;
    const count = isFirst ? created.length : Math.max(1, Math.ceil(previousWinners.length / 2));
    const { placed, offBracket } = isFirst
      ? { placed: created, offBracket: false }
      : placeCreated(created, previousWinners, count);
    const used = new Set(created.flatMap((match) => [match.home, match.away]));
    const slots = placed.map((match, slot): CustomResultSlot => {
      if (match)
        return {
          match,
          home: match.home,
          away: match.away_team_id ? match.away : null,
          homePlaceholder: match.home,
          awayPlaceholder: match.away_team_id ? match.away : BYE_LABEL,
          isBye: !match.away_team_id,
        };
      const home = previousWinners[slot * 2] ?? null;
      const away = previousWinners[slot * 2 + 1] ?? null;
      // Con un cruce creado fuera del cuadro no se sabe quién juega el que falta.
      if ([home, away].some((team) => team && used.has(team)))
        return {
          match: null,
          home: null,
          away: null,
          homePlaceholder: 'Por definir',
          awayPlaceholder: 'Por definir',
          isBye: false,
        };
      const isBye = slot * 2 + 1 >= previousWinners.length;
      return {
        match: null,
        home,
        away,
        homePlaceholder: home ?? winnerPlaceholder(slot * 2 + 1, previousWinners.length),
        awayPlaceholder: isBye
          ? BYE_LABEL
          : (away ?? winnerPlaceholder(slot * 2 + 2, previousWinners.length)),
        isBye,
      };
    });
    previousWinners = slots.map((slot) =>
      slot.match ? customMatchWinner(slot.match) : slot.isBye ? slot.home : null,
    );
    result.push({
      roundIndex,
      title: getCustomRoundTitle(roundIndex, totalRounds),
      slots,
      offBracket,
    });
  }
  return result;
}

interface NextCustomRound {
  /** Número de la ronda, desde 1. */
  round: number;
  title: string;
  /** Cruces que ya se conocen; sin rival, el equipo pasa directo. */
  pairs: { home: string; away: string | null }[];
}

/**
 * Cruces que faltan por crear y ya se conocen, en el orden del cuadro. Se paran en el primero sin
 * decidir. Un pase directo no hace falta crearlo: si es lo único que falta, no falta nada.
 */
export function nextCustomRound(matches: Match[]): NextCustomRound | null {
  const rounds = computeCustomResultRounds(matches);
  const round = rounds.find((candidate) =>
    candidate.slots.some((slot) => !slot.match && !slot.isBye),
  );
  if (!round) return null;
  // Tras una ronda con cruces de fuera del cuadro solo es seguro el que junta a los dos que quedan.
  if (rounds[round.roundIndex - 1]?.offBracket && round.slots.length > 1) return null;
  const pairs: NextCustomRound['pairs'] = [];
  for (const slot of round.slots) {
    if (slot.match) continue;
    if (!slot.home || (!slot.away && !slot.isBye)) break;
    pairs.push({ home: slot.home, away: slot.away });
  }
  return pairs.length ? { round: round.roundIndex + 1, title: round.title, pairs } : null;
}

/**
 * Rondas con cruces por jugar sin fecha, que no se cerrarían a su hora. Si cada ronda se cierra entera, basta con
 * que uno de sus cruces tenga fecha o resultado. Los descansos no se juegan.
 */
export function undatedCustomRounds(
  matches: Match[],
  perMatch: boolean,
): { title: string; ties: Match[] }[] {
  return computeCustomResultRounds(matches).flatMap(({ title, slots }) => {
    const ties = slots.flatMap(({ match }) => (match?.away_team_id ? [match] : []));
    const undated = ties.filter((match) => !match.date && !match.finished);
    return undated.length && (perMatch || undated.length === ties.length)
      ? [{ title, ties: undated }]
      : [];
  });
}

/** Nombre corto de una ronda, como en las columnas del cuadro oficial. */
export function getCustomRoundShortTitle(roundIndex: number, totalRounds: number): string {
  const titles = ['Final', 'Semis', 'Cuartos', 'Octavos', '16avos'];
  return titles[totalRounds - 1 - roundIndex] ?? `Ronda ${roundIndex + 1}`;
}

export interface CustomCanvasLayout<S> {
  /** Rondas antes de la final; la última son las semifinales. */
  roundLabels: string[];
  left: S[][];
  right: S[][];
  /** Cruce de la final, si el cuadro tiene alguno. */
  final: S | null;
}

/**
 * Reparte las rondas de un cuadro personalizado entre las dos mitades del lienzo del cuadro oficial:
 * el cruce `m` de una ronda sale de los cruces `2m` y `2m + 1` de la anterior, así que cada mitad
 * se queda con los cruces que acaban en su semifinal.
 */
export function splitCustomRounds<S>(rounds: S[][]): CustomCanvasLayout<S> {
  const total = rounds.length;
  const left: S[][] = [];
  const right: S[][] = [];
  for (let roundIndex = 0; roundIndex < total - 1; roundIndex++) {
    const half = 2 ** (total - 2 - roundIndex);
    left.push(rounds[roundIndex].slice(0, half));
    right.push(rounds[roundIndex].slice(half));
  }
  return {
    roundLabels: left.map((_, roundIndex) => getCustomRoundShortTitle(roundIndex, total)),
    left,
    right,
    final: rounds[total - 1]?.[0] ?? null,
  };
}

/** Posición del cruce en su ronda a partir de su mitad del lienzo. */
export function customRoundMatchIndex(
  layout: CustomCanvasLayout<unknown>,
  side: 'left' | 'right',
  roundIndex: number,
  matchIndex: number,
): number {
  return side === 'left' ? matchIndex : (layout.left[roundIndex]?.length ?? 0) + matchIndex;
}

const byDate = (left: Match, right: Match) =>
  (left.date ?? '￿').localeCompare(right.date ?? '￿') || left.id - right.id;

/** Partidos pendientes con los dos rivales, por fecha y los que no tienen fecha al final. */
function pendingCustomMatches(matches: Match[]): Match[] {
  return matches.filter((match) => match.away_team_id && !match.finished).sort(byDate);
}

/**
 * Partidos para el panel de partidos: los próximos (los que no tienen fecha, al final) y los jugados, del más reciente. No hay
 * directos: el resultado lo apunta el administrador al acabar.
 */
export function customMatchRadar(matches: Match[], now = new Date()): MatchRadar {
  return {
    live: [],
    next: pendingCustomMatches(matches).filter(
      (match) => !match.date || new Date(match.date) > now,
    ),
    last: matches
      .filter((match) => match.away_team_id && match.finished)
      .sort(byDate)
      .reverse(),
  };
}

/** Próximo cruce pendiente del cuadro con los dos rivales decididos. */
export function nextCustomBracketMatch(matches: Match[]): Match | null {
  return pendingCustomMatches(matches).find((match) => customRoundNumber(match) != null) ?? null;
}
