import type {
  BoardMatch,
  BoardMatchSummary,
  BoardRules,
  BoardSheet,
  BoardSide,
  BoardSideSummary,
} from '../../services/endpoints/board';

/** Las siete hojas, con el nombre y la explicación que ve el usuario. */
export const SHEETS: { value: BoardSheet; label: string; hint: string }[] = [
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

const sheetLabel = (sheet: BoardSheet) =>
  SHEETS.find((item) => item.value === sheet)?.label ?? sheet;

/** Resumen corto de las reglas: «gana quien menos · fuera al pasar de 100». */
export function rulesSummary(sheet: BoardSheet, rules: BoardRules): string {
  const parts: string[] = [sheetLabel(sheet)];
  if (rules.teams === 'TEAMS') parts.push('por parejas o equipos');
  if (rules.teams === 'FACTIONS') parts.push('por bandos');
  if (sheet === 'ROUND_POINTS' || sheet === 'FINAL') {
    parts.push(rules.direction === 'LOW' ? 'gana quien menos' : 'gana quien más');
  }
  if (rules.target) {
    if (sheet === 'ROUND_POINTS') {
      parts.push(
        rules.atTarget === 'OUT' ? `fuera al pasar de ${rules.target}` : `a ${rules.target} puntos`,
      );
    } else if (sheet === 'SETS') {
      parts.push(`juegos a ${rules.setPoints ?? '?'}, gana quien gana ${rules.target}`);
    } else {
      parts.push(`gana quien llega a ${rules.target}`);
    }
  } else if (sheet === 'SETS' && rules.setPoints) {
    parts.push(`juegos a ${rules.setPoints}`);
  }
  if (rules.rounds) parts.push(`${rules.rounds} rondas`);
  return parts.join(' · ');
}

/** Puntos de liga por puesto, en texto: «1.º 3 · 2.º 1». */
export function leaguePointsSummary(rules: BoardRules): string {
  const table = rules.leaguePoints?.length ? rules.leaguePoints : [3, 1];
  return table.map((points, index) => `${index + 1}.º ${points}`).join(' · ');
}

const dayFormat = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** «viernes, 5 de diciembre» a partir de «2026-12-05». */
export function formatDay(day: string | null | undefined): string {
  if (!day) return '';
  const [year, month, date] = day.split('-').map(Number);
  return dayFormat.format(new Date(year, month - 1, date));
}

type AnySide = BoardSide | BoardSideSummary;

/** Nombre de un lado: el del equipo si lo tiene; si no, sus jugadores («Ana y Bea»). */
export function sideName(
  side: AnySide,
  names: Map<number, string> | ((id: number) => string),
): string {
  if (side.name) return side.name;
  const lookup = typeof names === 'function' ? names : (id: number) => names.get(id) ?? '?';
  const list = side.playerIds.map(lookup);
  if (list.length <= 1) return list[0] ?? '?';
  return `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}`;
}

/** Quién ha ganado una partida terminada, en texto. */
export function winnerText(
  match: BoardMatchSummary | BoardMatch,
  names: Map<number, string>,
): string {
  const sides = match.sides as AnySide[];
  if (match.status !== 'FINISHED') return 'En juego';
  if (match.sheet === 'COOP') return sides[0]?.placement === 1 ? 'Ganaron todos' : 'Ganó el juego';
  const first = sides.filter((side) => side.placement === 1);
  if (first.length === sides.length && sides.length > 1) return 'Empate';
  return `Gana ${first.map((side) => sideName(side, names)).join(' y ')}`;
}

/** Mapa id → nombre de los jugadores de la liga. */
export const nameMap = (players: { id: number; name: string }[]) =>
  new Map(players.map((player) => [player.id, player.name]));

/** Número de una ronda o mano según la hoja. */
export function entryLabel(sheet: BoardSheet): string {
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

/** «3 puntos», «1 punto». */
export const pointsLabel = (points: number) => `${points} ${points === 1 ? 'punto' : 'puntos'}`;
