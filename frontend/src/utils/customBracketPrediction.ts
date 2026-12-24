import type { Match, PredictionData } from '../types/api';
import {
  computeCustomBracketRounds,
  customMatchWinner,
  pairWinners,
  type CustomPair,
} from './customBracket';

interface NamedTeam {
  name: string;
  groupName: string | null;
}

/** Equipos de cada grupo, con los grupos en orden alfabético. */
export function teamsByGroup(teams: NamedTeam[]): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const team of teams) {
    if (team.groupName) (result[team.groupName] ??= []).push(team.name);
  }
  return Object.fromEntries(
    Object.entries(result).sort(([left], [right]) => left.localeCompare(right, 'es')),
  );
}

/**
 * Cruces de la primera ronda. Los oficiales ya llegan en el orden en que se pintan. Con solo un descanso aún
 * no hay cuadro que rellenar.
 */
export function firstRoundPairs(matches: Match[], official: boolean): CustomPair[] {
  const pairs = matches
    .filter((match) => match.round === 'bracket-1')
    .sort((left, right) => (official ? 0 : left.id - right.id))
    .map((match): CustomPair => [match.home, match.away_team_id ? match.away : null]);
  return pairs.length === 1 && pairs[0][1] === null ? [] : pairs;
}

export interface BracketResults {
  /** Ganadores reales de cada ronda, para marcar aciertos y fallos. */
  realWinners: Set<string>[];
  /** Ronda en la que cayó cada equipo, para marcarlo eliminado desde ahí en adelante. */
  eliminatedAt: Map<string, number>;
  /** Rondas en las que ya se han jugado todos los cruces (los pases directos cuentan como jugados). */
  decidedRounds: boolean[];
}

/** Lo que ya ha pasado en el cuadro real, ronda a ronda («bracket-N»). */
export function bracketResults(matches: Match[]): BracketResults {
  const realWinners: Set<string>[] = [];
  const eliminatedAt = new Map<string, number>();
  const decidedRounds: boolean[] = [];
  for (const match of matches) {
    const found = /^bracket-(\d+)$/.exec(match.round ?? '');
    if (!found) continue;
    const index = Number(found[1]) - 1;
    decidedRounds[index] =
      (decidedRounds[index] ?? true) && (!match.away_team_id || match.finished);
    const winner = match.away_team_id ? customMatchWinner(match) : null;
    if (!winner) continue;
    (realWinners[index] ??= new Set()).add(winner);
    const loser = winner === match.home ? match.away : match.home;
    if (loser) eliminatedAt.set(loser, index);
  }
  return { realWinners, eliminatedAt, decidedRounds };
}

interface PredictionInput {
  firstRound: CustomPair[];
  picks: string[][];
  groups: Record<string, string[]>;
  teamsByGroup: Record<string, string[]>;
  /** Cuadro completo: también hay que ordenar los grupos. */
  isFullBracket: boolean;
  userName: string;
  predictionName: string;
}

/** Si el orden elegido tiene a todos los equipos del grupo, cada uno una vez. */
const isGroupOrdered = (order: string[], members: string[]) =>
  order.length === members.length &&
  new Set(order).size === members.length &&
  order.every((name) => members.includes(name));

/** Lo que falta para poder guardar: «falta el grupo A y 2 cruces». Vacío si no falta nada. */
export function missingCustomPicks({
  firstRound,
  picks,
  groups,
  teamsByGroup: groupTeams,
  isFullBracket,
}: Omit<PredictionInput, 'userName' | 'predictionName'>): string {
  const open = Object.entries(isFullBracket ? groupTeams : {})
    .filter(([group, members]) => !isGroupOrdered(groups[group] ?? [], members))
    .map(([group]) => group);
  const ties = computeCustomBracketRounds(firstRound, picks).flatMap(({ matches }, round) =>
    matches.filter((match, index) => {
      const pick = picks[round]?.[index];
      return !match.isBye && !(pick && (pick === match.home || pick === match.away));
    }),
  ).length;
  const parts = [
    open.length === 1 && `el grupo ${open[0]}`,
    open.length > 1 &&
      `los grupos ${new Intl.ListFormat('es', { type: 'conjunction' }).format(open)}`,
    ties > 0 && `${ties} ${ties === 1 ? 'cruce' : 'cruces'}`,
  ].filter(Boolean);
  if (!parts.length) return '';
  const single = parts.length === 1 && open.length + ties === 1;
  return `${single ? 'falta' : 'faltan'} ${parts.join(' y ')}`;
}

/**
 * El pronóstico listo para guardar, o null si falta algún grupo o algún cruce por elegir. En un cuadro
 * completo sin cruces todavía, los grupos se guardan solos.
 */
export function completeCustomPrediction({
  firstRound,
  picks,
  groups,
  teamsByGroup: groupTeams,
  isFullBracket,
  userName,
  predictionName,
}: PredictionInput): PredictionData | null {
  const orderedGroups: Record<string, string[]> = {};
  if (isFullBracket) {
    for (const [group, members] of Object.entries(groupTeams)) {
      const order = groups[group] ?? [];
      if (!isGroupOrdered(order, members)) return null;
      orderedGroups[group] = order;
    }
  }
  const base = {
    user: userName,
    prediction: predictionName.trim() || userName || 'Mi predicción',
    groups: orderedGroups,
    r16: [],
  };
  if (!firstRound.length) {
    return Object.keys(orderedGroups).length ? { ...base, customRounds: [], champion: null } : null;
  }
  const completed: string[][] = [];
  let current = firstRound;
  while (current.length > 0) {
    const winners = pairWinners(current, picks[completed.length] ?? []);
    if (!winners) return null;
    completed.push(winners);
    if (winners.length === 1) break;
    const next: CustomPair[] = [];
    for (let slot = 0; slot < winners.length; slot += 2) {
      next.push([winners[slot], winners[slot + 1] ?? null]);
    }
    current = next;
  }
  const champion = completed[completed.length - 1]?.[0];
  if (!champion) return null;
  return { ...base, customRounds: completed, champion };
}
