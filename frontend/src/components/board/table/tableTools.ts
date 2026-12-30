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
  /** Golpes habituales, además de partir por dos (Yu-Gi-Oh!). */
  blows?: number[];
}

/** Tanteo de dos bandos hasta cerrar un juego: lo lleva una persona. */
export interface TallyTool {
  kind: 'TALLY';
  steps: number[];
  /** Piedras y amarracos en vez de solo la cifra. */
  stones?: boolean;
  /** Se gana el juego de golpe. */
  instant?: string;
  /** De quién es la mano, que va rotando. */
  hand?: boolean;
  /** Hay que ganar de dos. */
  byTwo?: boolean;
}

/** Libreta: los puntos de cada uno, ronda a ronda, con teclado propio. */
export interface RoundsTool {
  kind: 'ROUNDS';
  /** Atajo del juego (el −10 de quien cierra en el chinchón). */
  shortcut?: number;
}

export type TableTool = LifeTool | TallyTool | RoundsTool;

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
  [/commander|\bedh\b/, life(40, [40, 30, 25], { poison: true, commander: true })],
  [/magic|\bmtg\b/, life(20, [20, 25, 30, 40], { poison: true })],
  [/yu-?gi-?oh/, life(8000, [8000, 4000], { step: 100, hold: 1000, blows: [50, 500, 1000] })],
  [/lorcana/, life(0, [0], { goal: 20 })],
  [/star wars: unlimited|\bswu\b/, life(30, [25, 27, 28, 30, 33])],
  [/flesh and blood/, life(40, [40, 20])],
];

const TALLY: [RegExp, Omit<TallyTool, 'kind'>][] = [
  [/\bmus\b/, { steps: [1, 2, 3, 5], stones: true, instant: 'Órdago', hand: true }],
  [/\btruco?\b/, { steps: [1, 2, 3, 4], instant: 'Joc fora', hand: true }],
  [/guinote/, { steps: [1, 5, 10, 20, 40] }],
  [/ping|tenis de mesa/, { steps: [1], byTwo: true }],
  [/padel|tenis/, { steps: [1] }],
  [/backgammon/, { steps: [1, 2, 3] }],
];

const find = <T>(list: [RegExp, T][], name: string) =>
  list.find(([pattern]) => pattern.test(name))?.[1];

/** Con qué se juega a pantalla completa, según el juego y cómo se apunta; null si no aporta nada. */
export function tableTool(match: BoardMatch): TableTool | null {
  const name = foldText(match.gameName);
  const { sheet, rules, sides } = match;
  if (rules.mode === 'ELIMINATION' || sheet === 'VERSUS') {
    const seats = sides.length;
    if (seats < 2 || seats > 6 || (sheet === 'VERSUS' && seats !== 2)) return null;
    return find(LIFE, name) ?? null;
  }
  if (sheet === 'SETS') {
    if (sides.length !== 2 || !rules.setPoints) return null;
    return { kind: 'TALLY', ...(find(TALLY, name) ?? { steps: [1, 5, 10] }) };
  }
  if (sheet !== 'ROUND_POINTS' || (rules.mode && rules.mode !== 'COUNTDOWN')) return null;
  return { kind: 'ROUNDS', shortcut: /chinchon/.test(name) ? -10 : undefined };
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
