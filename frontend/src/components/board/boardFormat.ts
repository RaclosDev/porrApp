import { longDay, parseIsoDay } from '../../utils/format';
import { toMadridLocal } from '../../utils/madridTime';
import type {
  BoardEntry,
  BoardMatch,
  BoardMatchSummary,
  BoardMode,
  BoardRules,
  BoardSheet,
  BoardSide,
  BoardSideSummary,
  BoardStandings,
} from '../../services/endpoints/board';

/** Las siete hojas, con el nombre y la explicación que ve el usuario. */
const SHEETS: { value: BoardSheet; label: string; hint: string }[] = [
  {
    value: 'WINNER',
    label: 'Ganador',
    hint: 'Un toque en quien gana. Catán rápido, parchís, Hombres lobo.',
  },
  {
    value: 'ROUND_POINTS',
    label: 'Puntos por ronda',
    hint: 'Los puntos de cada uno en cada ronda. Chinchón, Uno, polilla.',
  },
  {
    value: 'ROUND_WINS',
    label: 'Rondas ganadas',
    hint: 'Quién gana cada ronda; gana quien llega antes a N. Tute, billar.',
  },
  {
    value: 'SETS',
    label: 'Por juegos',
    hint: 'Puntos hasta cerrar un juego; gana quien gana N juegos. Mus, dardos.',
  },
  {
    value: 'FINAL',
    label: 'Resultado final',
    hint: 'Al acabar, los puntos de cada uno. Catán, Carcassonne, Wingspan.',
  },
  {
    value: 'VERSUS',
    label: 'Enfrentamiento',
    hint: 'Uno contra uno o equipos, con empate y marcador. Magic, ajedrez.',
  },
  {
    value: 'COOP',
    label: 'Cooperativo',
    hint: 'Todos contra el juego: se gana o se pierde juntos. Pandemic.',
  },
];

/** Una manera de apuntar: una de las siete hojas o una variante suya con su propia pantalla. */
export interface BoardForm {
  id: BoardSheet | BoardMode;
  sheet: BoardSheet;
  mode: BoardMode | null;
  label: string;
  hint: string;
}

const MODE_FORMS: BoardForm[] = [
  {
    id: 'ELIMINATION',
    sheet: 'ROUND_POINTS',
    mode: 'ELIMINATION',
    label: 'Orden de caída',
    hint: 'Un toque en quien va cayendo; gana el último en pie. Risk, Jenga.',
  },
  {
    id: 'COUNTDOWN',
    sheet: 'ROUND_POINTS',
    mode: 'COUNTDOWN',
    label: 'Cuenta atrás',
    hint: 'Se parte de un número y se va restando. Dardos 301, las vidas de Magic.',
  },
  {
    id: 'BIDS',
    sheet: 'ROUND_POINTS',
    mode: 'BIDS',
    label: 'Bazas pedidas',
    hint: 'Cada uno dice las bazas que hará y los puntos salen solos. La pocha, Wizard.',
  },
  {
    id: 'CATEGORIES',
    sheet: 'FINAL',
    mode: 'CATEGORIES',
    label: 'Por categorías',
    hint: 'Los puntos de cada apartado y la suma sale sola. 7 Wonders, Agricola.',
  },
  {
    id: 'CHIPS',
    sheet: 'FINAL',
    mode: 'CHIPS',
    label: 'Fichas',
    hint: 'Lo que gana o pierde cada uno; entre todos tiene que cuadrar a cero. Mahjong, cartas con fichas.',
  },
  {
    id: 'TIME',
    sheet: 'FINAL',
    mode: 'TIME',
    label: 'Tiempo',
    hint: 'El tiempo de cada uno; gana el más rápido. Puzles, salas de escape, carreras.',
  },
];

/** Todas las maneras de apuntar, en el orden en que se ofrecen al crear un juego. */
export const FORMS: BoardForm[] = [
  ...SHEETS.map((sheet) => ({
    id: sheet.value,
    sheet: sheet.value,
    mode: null,
    label: sheet.label,
    hint: sheet.hint,
  })),
  ...MODE_FORMS,
];

export const formOf = (sheet: BoardSheet, rules: BoardRules | null | undefined): BoardForm =>
  FORMS.find((form) => form.id === (rules?.mode ?? sheet)) ?? FORMS[0];

/** «2:05», «1:02:05»: un tiempo guardado en segundos. */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/**
 * Puntos de una ronda de bazas pedidas: acertar da 10 y 5 más por baza; fallar resta 5 por baza de diferencia. En el
 * Wizard, 20 y 10 más por baza, y 10 menos por cada una de diferencia.
 */
export const bidPoints = (bid: number, made: number, game = '') => {
  const [hit, each] = /\bwizard\b/i.test(game) ? [20, 10] : [10, 5];
  return bid === made ? hit + each * made : -each * Math.abs(bid - made);
};

/** Lo que se enseña como marcador de un lado: lo que le queda en una cuenta atrás, el tiempo o el total. */
export function shownTotal(rules: BoardRules, total: number): string {
  if (rules.mode === 'COUNTDOWN' && rules.start) return String(rules.start - total);
  if (rules.mode === 'TIME') return total > 0 ? formatTime(total) : '–';
  return String(total);
}

/** Resumen corto de las reglas: «gana quien menos · fuera al pasar de 100». */
export function rulesSummary(sheet: BoardSheet, rules: BoardRules): string {
  const parts: string[] = [formOf(sheet, rules).label];
  if (sheet !== 'COOP' && rules.teams === 'TEAMS') parts.push('por parejas o equipos');
  if (sheet !== 'COOP' && rules.teams === 'FACTIONS') parts.push('por bandos');
  if (rules.mode === 'ELIMINATION') parts.push('gana el último en pie');
  else if (rules.mode === 'COUNTDOWN') {
    parts.push(`desde ${rules.start ?? '?'}`);
    parts.push(
      rules.atTarget === 'OUT' ? 'quien llega a cero queda fuera' : 'gana quien llega justo a cero',
    );
  } else if (rules.mode === 'CHIPS') parts.push('tiene que cuadrar a cero');
  else if (rules.mode === 'TIME') parts.push('gana el más rápido');
  else if (rules.mode === 'BIDS') parts.push('gana quien más');
  else {
    if (sheet === 'ROUND_POINTS' || sheet === 'FINAL') {
      parts.push(rules.direction === 'LOW' ? 'gana quien menos' : 'gana quien más');
    }
    // En las de un solo resultado, un objetivo que quedara de otra manera de apuntar no cuenta.
    if (rules.target && sheet !== 'WINNER' && sheet !== 'FINAL' && sheet !== 'COOP') {
      if (sheet === 'ROUND_POINTS') {
        parts.push(
          rules.atTarget === 'OUT'
            ? `fuera al pasar de ${rules.target}`
            : `a ${rules.target} puntos`,
        );
      } else if (sheet === 'SETS') {
        parts.push(`juegos a ${rules.setPoints ?? '?'}, gana quien gana ${rules.target}`);
      } else {
        parts.push(`gana quien llega a ${rules.target}`);
      }
    } else if (sheet === 'SETS' && rules.setPoints) {
      parts.push(`juegos a ${rules.setPoints}`);
    }
  }
  if (rules.rounds) parts.push(`${rules.rounds} rondas`);
  return parts.join(' · ');
}

/** Solo las reglas, sin la manera de apuntar, que en la hoja ya se ve: «Gana quien menos · fuera al pasar de 100». */
export function rulesHint(sheet: BoardSheet, rules: BoardRules): string {
  const text = rulesSummary(sheet, rules).split(' · ').slice(1).join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Maneras de repartir los puntos de liga de un juego. */
export type PointSystemId = 'PODIUM' | 'ONE' | 'LONG' | 'SIZE' | 'GAME' | 'MANUAL' | 'CUSTOM';

export const POINT_SYSTEMS: {
  id: PointSystemId;
  label: string;
  hint: string;
  table?: number[];
}[] = [
  {
    id: 'PODIUM',
    label: 'Podio',
    hint: '3 al primero y 1 al segundo. En un duelo, 3 por ganar y 1 por empatar.',
  },
  { id: 'ONE', label: 'Solo gana uno', hint: '1 punto a quien gana y nada al resto.', table: [1] },
  {
    id: 'LONG',
    label: 'Podio largo',
    hint: '5, 3, 2 y 1 a los cuatro primeros, para mesas grandes.',
    table: [5, 3, 2, 1],
  },
  {
    id: 'SIZE',
    label: 'Según la mesa',
    hint: '1 punto por cada rival al que superas: ganar a cinco vale más que ganar a dos.',
  },
  {
    id: 'GAME',
    label: 'Los puntos del juego',
    hint: 'Lo que haces en la partida va tal cual al ranking.',
  },
  {
    id: 'MANUAL',
    label: 'A mano',
    hint: 'Al terminar repartís los puntos como queráis.',
  },
  { id: 'CUSTOM', label: 'Otra tabla', hint: 'Tus propios puntos por puesto.' },
];

const sameTable = (a: number[], b: number[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** Lo que hace un reparto, en una frase. Si solo se apunta quién gana, los puestos siguientes no suman. */
export function pointSystemHint(id: PointSystemId, sheet: BoardSheet): string {
  const system = POINT_SYSTEMS.find((item) => item.id === id) ?? POINT_SYSTEMS[0];
  if (sheet !== 'WINNER') return system.hint;
  if (id === 'PODIUM') return '3 puntos a quien gana y nada al resto.';
  if (id === 'LONG') return '5 puntos a quien gana y nada al resto.';
  if (id === 'CUSTOM') return 'Quien gana se lleva el primer número y el resto, nada.';
  return system.hint;
}

export function pointSystemOf(rules: BoardRules): PointSystemId {
  if (rules.leagueSystem === 'SIZE' || rules.leagueSystem === 'GAME') return rules.leagueSystem;
  if (rules.leagueSystem === 'MANUAL') return 'MANUAL';
  const table = rules.leaguePoints;
  if (!table?.length || sameTable(table, [3, 1])) return 'PODIUM';
  return (
    POINT_SYSTEMS.find((system) => system.table && sameTable(system.table, table))?.id ?? 'CUSTOM'
  );
}

/**
 * Los puntos del juego valen como puntos de liga, salvo donde gana quien menos suma o el más rápido:
 * ahí el último se llevaría más (la misma regla que en el servidor).
 */
export const gamePointsFit = (sheet: BoardSheet, rules: BoardRules) =>
  (sheet !== 'ROUND_POINTS' && sheet !== 'FINAL') ||
  rules.direction !== 'LOW' ||
  rules.mode === 'ELIMINATION';

/** Puntos de liga de un juego, en texto: «1.º 3 · 2.º 1», «1 por cada rival superado · cuenta doble». */
export function leaguePointsSummary(rules: BoardRules, sheet: BoardSheet): string {
  if (rules.leagueSystem === 'MANUAL') return 'se reparten a mano al terminar';
  const places = rules.leaguePoints?.length ? rules.leaguePoints : [3, 1];
  // Si solo se apunta quién gana, nadie más suma.
  const table = sheet === 'WINNER' ? places.slice(0, 1) : places;
  const parts = [
    rules.leagueSystem === 'SIZE'
      ? '1 por cada rival superado'
      : rules.leagueSystem === 'GAME' && gamePointsFit(sheet, rules)
        ? 'los de la propia partida'
        : table.map((points, index) => `${index + 1}.º ${points}`).join(' · '),
  ];
  const weight = rules.weight ?? 1;
  if (weight === 2) parts.push('cuenta doble');
  else if (weight === 3) parts.push('cuenta triple');
  else if (weight > 3) parts.push(`cuenta por ${weight}`);
  if (rules.attendancePoint) parts.push('+1 por jugar');
  return parts.join(' · ');
}

/** El día de juego de ahora, como en el servidor: hasta las 6:00 de Madrid sigue siendo la noche anterior. */
export const boardToday = () => toMadridLocal(Date.now() - 6 * 3_600_000).slice(0, 10);

/** «viernes, 5 de diciembre» a partir de «2026-12-05»; con su año si es de uno anterior. */
export function formatDay(day: string | null | undefined): string {
  if (!day) return '';
  const date = parseIsoDay(day);
  const year = date.getFullYear();
  return year < new Date().getFullYear() ? `${longDay(date)} de ${year}` : longDay(date);
}

type AnySide = BoardSide | BoardSideSummary;

const GENERIC_SIDE = /^(Equipo|Bando|Pareja) \d+$/;

/** Nombre de un lado: el del equipo si lo tiene; si no, sus jugadores («Ana y Bea»). */
export function sideName(
  side: AnySide,
  names: Map<number, string> | ((id: number) => string),
): string {
  // «Equipo 1» es el nombre que se pone solo: dice más quiénes son.
  if (side.name && !(GENERIC_SIDE.test(side.name) && side.playerIds.length > 0)) return side.name;
  const lookup = typeof names === 'function' ? names : (id: number) => names.get(id) ?? '?';
  const list = side.playerIds.map(lookup);
  if (list.length <= 1) return list[0] ?? '?';
  return `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}`;
}

/** Una partida de un solo lado, sin rival: se guarda, pero no da puntos. */
export const isSolo = (match: Pick<BoardMatchSummary | BoardMatch, 'sheet' | 'sides'>): boolean =>
  match.sheet !== 'COOP' && match.sides.length === 1;

/** Quién ha ganado una partida terminada, en texto. */
export function winnerText(
  match: BoardMatchSummary | BoardMatch,
  names: Map<number, string>,
): string {
  const sides = match.sides as AnySide[];
  if (match.status !== 'FINISHED') return 'En juego';
  if (match.sheet === 'COOP') return sides[0]?.placement === 1 ? 'Ganaron todos' : 'Ganó el juego';
  if (isSolo(match)) return 'En solitario';
  const first = sides.filter((side) => side.placement === 1);
  if (first.length === sides.length && sides.length > 1) return 'Empate';
  const winners = first.map((side) => sideName(side, names)).join(' y ');
  // Una pareja sin nombre propio sale como «Ana y Jokin»: también son varios.
  const several = first.some(
    (side) => side.playerIds.length > 1 && sideName(side, names) !== side.name,
  );
  return `${first.length > 1 || several ? 'Ganan' : 'Gana'} ${winners}`;
}

/** Puesto de cada fila: empatados a puntos (o a media), victorias y partidas lo comparten. */
export function standingRanks(
  rows: BoardStandings['rows'],
  mode: BoardStandings['mode'],
): number[] {
  return rows.map(
    (row) =>
      rows.findIndex(
        (other) =>
          (mode === 'AVERAGE'
            ? other.average === row.average && other.qualified === row.qualified
            : other.leaguePoints === row.leaguePoints) &&
          other.wins === row.wins &&
          other.played === row.played,
      ) + 1,
  );
}

/** Puestos del podio (1.º a 3.º), con los empatados juntos en el mismo cromo. */
export function podiumSteps(rows: BoardStandings['rows'], mode: BoardStandings['mode']) {
  const ranks = standingRanks(rows, mode);
  return [1, 2, 3]
    .map((place) => ({
      place,
      // Con cero puntos no se sube al podio.
      tied: rows.filter(
        (row, index) => row.qualified && ranks[index] === place && row.leaguePoints > 0,
      ),
    }))
    .filter(({ tied }) => tied.length > 0);
}

/** Quién va en cabeza, con los empatados: «Ana», «Ana y Jokin» o «Ana y 2 más». */
export function leadersText(names: string[]): string | undefined {
  if (names.length <= 2) return names.join(' y ') || undefined;
  return `${names[0]} y ${names.length - 1} más`;
}

/** Mapa id → nombre de los jugadores de la liga. */
export const nameMap = (players: { id: number; name: string }[]) =>
  new Map(players.map((player) => [player.id, player.name]));

/** Número de una ronda o mano según la hoja. */
function entryLabel(sheet: BoardSheet): string {
  switch (sheet) {
    case 'SETS':
      return 'Mano';
    case 'VERSUS':
      return 'Partida';
    case 'FINAL':
    case 'WINNER':
    case 'COOP':
      return 'Resultado';
    default:
      return 'Ronda';
  }
}

export const isSingleShot = (sheet: BoardSheet, rules: BoardRules) =>
  sheet === 'WINNER' ||
  sheet === 'FINAL' ||
  sheet === 'COOP' ||
  (sheet === 'VERSUS' && !rules.target);

/** Si hay cifra que enseñar: donde solo cuenta quién gana o quién cae, no la hay. */
export function hasScore({ sheet, rules, entries, status }: BoardMatch) {
  if (sheet === 'WINNER' || sheet === 'COOP' || rules.mode === 'ELIMINATION') return false;
  if (!isSingleShot(sheet, rules)) return true;
  if (sheet === 'VERSUS') {
    return entries.some((entry) => entry.values.some((value) => value.points));
  }
  return entries.length > 0 || status === 'FINISHED';
}

/** «3 puntos», «1 punto». */
export const pointsLabel = (points: number) => `${points} ${points === 1 ? 'punto' : 'puntos'}`;

export const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

/** «Corregir ronda 3»: qué apunte se está corrigiendo. */
export const correctionTitle = (match: BoardMatch, entry: BoardEntry) =>
  `Corregir ${entryLabel(match.sheet).toLowerCase()} ${entry.number}`;
