import type { BoardMatch } from '../../../services/endpoints/board';
import { foldText } from '../../../utils/text';

/** Contador de vidas (o de lo que se junte): un sitio por jugador, girado hacia él. */
export interface LifeTool {
  kind: 'LIFE';
  /** Con lo que se empieza y las otras opciones habituales. */
  start: number;
  starts: number[];
  /** Lo que cambia un toque y dejar pulsado. */
  step: number;
  hold: number;
  /** Gana quien llega; sin meta, cae quien se queda a cero. */
  goal?: number;
  poison?: boolean;
  commander?: boolean;
  /** Partir por dos (Yu-Gi-Oh!). */
  half?: boolean;
  /** Cada uno empieza con lo suyo, según su base o su héroe. */
  own?: boolean;
  /** Se cuentan puntos y no vidas: nadie cae, y al acabar gana quien más tiene. */
  score?: boolean;
}

/** Tanteo de dos bandos hasta cerrar un juego: lo lleva una persona. */
export interface TallyTool {
  kind: 'TALLY';
  steps: number[];
  /** Piedras y amarracos en vez de solo la cifra. */
  stones?: boolean;
  /** Cualquier otra cantidad, con teclado. */
  typed?: boolean;
  /** Se gana el juego de golpe; `counts` es el dato extra que suma. */
  instant?: { label: string; counts?: string };
  /** De quién es la mano, que va rotando. */
  hand?: boolean;
  /** Hay que ganar de dos, salvo que se llegue a `cap`. */
  byTwo?: boolean;
  cap?: number;
  /** Saca uno dos veces y luego el otro; desde el empate a uno del final, una cada uno. */
  serve?: boolean;
  /** Si los dos pasan de la meta no gana quien más suma: se pregunta. */
  both?: boolean;
  /** Cómo se llama lo que se gana. */
  unit?: string;
}

/** Libreta: los puntos de cada uno, ronda a ronda, con teclado propio. */
export interface RoundsTool {
  kind: 'ROUNDS';
  /** Puntos con nombre propio (el −10 de quien cierra en el chinchón). */
  shortcuts?: number[];
  /** Vuelve a la partida quien se ha pasado, con los puntos del que más lleva. */
  rejoin?: boolean;
  /** Una jugada que gana la partida entera. */
  wins?: string;
  /** Quien cierra suma lo que les queda a los demás, que lo restan. */
  owed?: boolean;
  /** Segundos de cada turno, con sus aciertos. */
  timer?: number;
  /** Lo que se juega en cada ronda. */
  names?: string[];
  /** Es de cartas y se reparte por turnos. */
  deals?: boolean;
  /** Cómo se llama cada ronda. */
  unit?: string;
}

/** Bazas: pedir, jugar y hacer. */
export interface BidsTool {
  kind: 'BIDS';
  /** Lo pedido entre todos no puede sumar las bazas que hay. */
  lastCannotMatch?: boolean;
}

/** Reloj de ajedrez. */
interface ClockTool {
  kind: 'CLOCK';
}

export type TableTool = LifeTool | TallyTool | RoundsTool | BidsTool | ClockTool;

const life = (start: number, starts: number[], more: Partial<LifeTool> = {}): LifeTool => ({
  kind: 'LIFE',
  start,
  starts,
  step: 1,
  hold: 5,
  ...more,
});

/** Por nombre, como los dibujos: sirve también para un «Magic Modern» creado a mano. */
const LIFE: [RegExp, LifeTool][] = [
  [/commander|\bedh\b/, life(40, [40, 30, 25, 20], { poison: true, commander: true })],
  [/magic|\bmtg\b/, life(20, [20, 25, 30, 40], { poison: true })],
  [/yu-?gi-?oh/, life(8000, [8000, 4000], { step: 100, hold: 1000, half: true })],
  [/lorcana/, life(0, [0], { goal: 20 })],
  [/star wars: unlimited|\bswu\b/, life(30, [30, 28, 27, 26, 25, 24, 33, 34, 35], { own: true })],
  [/riftbound/, life(0, [0], { goal: 8 })],
  [
    /warhammer|age of sigmar|kill team|old world|x-wing|legion|crisis protocol|blood bowl/,
    life(0, [0], { score: true }),
  ],
  [/flesh and blood/, life(40, [40, 38, 36, 32, 30, 20, 18, 15], { own: true })],
];

const TALLY: [RegExp, Omit<TallyTool, 'kind'>][] = [
  [
    /\bmus\b/,
    {
      steps: [1, 2, 3, 5],
      stones: true,
      instant: { label: 'Órdago', counts: 'ordagos' },
      hand: true,
    },
  ],
  [/\btruco\b/, { steps: [1, 2, 3, 4], hand: true }],
  [/\btruc\b/, { steps: [1, 2, 3, 4], instant: { label: 'Joc fora' }, hand: true }],
  [/guinote/, { steps: [1, 5, 10, 20, 40], typed: true, both: true }],
  [/cuatrola/, { steps: [1, 2, 4, 5] }],
  [/petanca/, { steps: [1, 2, 3] }],
  [/ping|tenis de mesa/, { steps: [1], byTwo: true, serve: true }],
  [/padel|tenis/, { steps: [1], byTwo: true, cap: 7, unit: 'Set' }],
  [/backgammon/, { steps: [1, 2, 3, 4] }],
];

/** Los siete contratos del continental. */
const CONTRACTS = [
  'Dos tríos',
  'Un trío y una escalera',
  'Dos escaleras',
  'Tres tríos',
  'Dos tríos y una escalera',
  'Un trío y dos escaleras',
  'Tres escaleras',
];

const DEALS =
  /chinchon|rummy(?!kub)|continental|canasta|corazones|spades|bridge|belote|ocho locos|escoba|butifarra|tute|brisca|skip-bo|skyjo|phase 10|skull king|sea salt|toma 6|flip 7|\buno\b/;

const find = <T>(list: [RegExp, T][], name: string) =>
  list.find(([pattern]) => pattern.test(name))?.[1];

/** Con qué se juega a pantalla completa, según el juego y cómo se apunta; null si no aporta nada. */
export function tableTool(match: BoardMatch): TableTool | null {
  const name = foldText(match.gameName);
  const { sheet, rules, sides } = match;
  if (rules.mode === 'ELIMINATION' || sheet === 'VERSUS') {
    const seats = sides.length;
    if (seats < 2 || seats > 6 || (sheet === 'VERSUS' && seats !== 2)) return null;
    if (sheet === 'VERSUS' && !rules.target && /ajedrez|\bdamas\b|^go$/.test(name)) {
      return { kind: 'CLOCK' };
    }
    const tool = find(LIFE, name);
    // El marcador se guarda como resultado: a varias partidas no hay dónde.
    return !tool || (tool.score && rules.target) ? null : tool;
  }
  if (sheet === 'SETS') {
    if (sides.length !== 2 || !rules.setPoints) return null;
    return { kind: 'TALLY', ...(find(TALLY, name) ?? { steps: [1, 5, 10], typed: true }) };
  }
  if (sheet === 'ROUND_POINTS' && rules.mode === 'BIDS') {
    return { kind: 'BIDS', lastCannotMatch: !/wizard/.test(name) };
  }
  if (sheet !== 'ROUND_POINTS' || (rules.mode && rules.mode !== 'COUNTDOWN')) return null;
  return {
    kind: 'ROUNDS',
    ...(/chinchon/.test(name)
      ? { shortcuts: [-10, -25], rejoin: rules.atTarget === 'OUT', wins: 'Chinchón' }
      : {}),
    ...(DEALS.test(name) ? { deals: true } : {}),
    ...(/golf/.test(name) ? { unit: 'Hoyo' } : {}),
    ...(/rummikub/.test(name) ? { owed: true } : {}),
    ...(/\btabu\b/.test(name) ? { timer: 60 } : /time.?s up/.test(name) ? { timer: 30 } : {}),
    ...(/continental/.test(name) ? { names: CONTRACTS } : {}),
  };
}

export type Turn = 0 | 90 | 180 | -90;

/**
 * Cómo se reparte la pantalla con el móvil en medio de la mesa: filas de sitios, cada uno girado hacia quien lo
 * mira. De pie, de dos en dos a los lados y el que sobra abajo; tumbado, una fila enfrente de otra.
 */
export function seating(count: number, portrait: boolean): Turn[][] {
  if (count === 2) return portrait ? [[180], [0]] : [[90, -90]];
  if (portrait) {
    const rows: Turn[][] = Array.from({ length: Math.floor(count / 2) }, () => [90, -90]);
    return count % 2 ? [...rows, [0]] : rows;
  }
  const top = Math.ceil(count / 2);
  return [Array<Turn>(top).fill(180), Array<Turn>(count - top).fill(0)];
}

/** Quienes juegan en el orden en que se sientan: las parejas van intercaladas. */
export const aroundTable = (match: BoardMatch) =>
  Array.from({ length: Math.max(...match.sides.map((side) => side.playerIds.length)) }, (_, seat) =>
    match.sides.map((side) => ({ sideId: side.id, name: side.playerNames[seat] })),
  )
    .flat()
    .filter((player) => player.name);
