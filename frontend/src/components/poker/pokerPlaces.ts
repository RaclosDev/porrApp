import { confirmAction } from '../../utils/confirmAction';
import { chips, euros } from './pokerFormat';

/** Fila de la clasificación final que se corrige; los empatados llevan el mismo puesto. */
export interface PlacedRow {
  playerId: number;
  name: string;
  place: number;
  /** Fichas contadas al cerrar; null si no se contaron. */
  chips: number | null;
}

/** Premio y puntos de cada posición, como texto de sus casillas. */
export interface PlaceSlot {
  prize: string;
  points: string;
}

/** Los tramos de la lista que comparten puesto, en posiciones: `[0, 1]` es un empate en cabeza. */
function tiesOf(rows: { place: number }[]): [number, number][] {
  const ties: [number, number][] = [];
  rows.forEach((row, index) => {
    if (index > 0 && row.place === rows[index - 1].place) ties[ties.length - 1][1] = index;
    else ties.push([index, index]);
  });
  return ties;
}

const tieKey = ([from, to]: [number, number]) => `${from}-${to}`;
export const tieKeys = (rows: { place: number }[]) => tiesOf(rows).map(tieKey);

const isTied = (rows: { place: number }[], index: number) =>
  rows[index].place === rows[index - 1]?.place || rows[index].place === rows[index + 1]?.place;

/**
 * Lleva una fila a otra posición y vuelve a numerar. Los empates de los demás se conservan; la que se
 * mueve queda sola en su puesto, salvo que caiga en medio de un empate: entonces lo comparte.
 */
export function moveRow<Row extends PlacedRow>(rows: Row[], from: number, to: number): Row[] {
  const next = [...rows];
  const [row] = next.splice(from, 1);
  const between = to > 0 && to < next.length && next[to - 1].place === next[to].place;
  next.splice(to, 0, { ...row, place: between ? next[to].place : 0 });
  const place: number[] = [];
  return next.map((item, index) => {
    const tied = index > 0 && item.place === next[index - 1].place;
    place.push(tied ? place[index - 1] : index + 1);
    return { ...item, place: place[index] };
  });
}

/** Adónde lleva ↑/↓: quien empata sale de su empate; los demás saltan entero al empate de al lado. */
export function stepTarget(rows: PlacedRow[], index: number, step: -1 | 1): number | null {
  const ties = tiesOf(rows);
  const own = ties.findIndex(([from, to]) => index >= from && index <= to);
  const target = isTied(rows, index) ? ties[own] : ties[own + step];
  if (!target) return null;
  return step < 0 ? target[0] : target[1];
}

const hundredths = (text: string) =>
  Math.max(0, Math.round((Number(text.replace(',', '.')) || 0) * 100));

/**
 * Cada premio va con su posición; si un movimiento deja un empate donde no lo había, los suyos se suman
 * y se parten. Los de `settled` se quedan como están escritos.
 */
export function evenSlots(slots: PlaceSlot[], rows: { place: number }[], settled: string[]) {
  const next = [...slots];
  for (const tie of tiesOf(rows)) {
    const [from, to] = tie;
    if (from === to || settled.includes(tieKey(tie))) continue;
    const count = to - from + 1;
    const share = (key: keyof PlaceSlot, offset: number) => {
      const total = slots.slice(from, to + 1).reduce((sum, slot) => sum + hundredths(slot[key]), 0);
      return String((Math.floor(total / count) + Number(offset < total % count)) / 100);
    };
    for (let index = from; index <= to; index++) {
      next[index] = { prize: share('prize', index - from), points: share('points', index - from) };
    }
  }
  return next;
}

/** El primer sitio donde los puestos no cuadran con las fichas contadas, en una frase; null si cuadran. */
export function chipsConflict(rows: PlacedRow[]): string | null {
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const [above, below] = [rows[i], rows[j]];
      if (above.chips === null || below.chips === null) continue;
      if (above.place === below.place) {
        if (above.chips !== below.chips) {
          return `${above.name} (${chips(above.chips)} fichas) empata con ${below.name} (${chips(below.chips)}).`;
        }
      } else if (above.chips < below.chips || (above.chips === below.chips && above.chips > 0)) {
        return `${above.name} (${chips(above.chips)} fichas) queda por delante de ${below.name} (${chips(below.chips)}).`;
      }
    }
  }
  return null;
}

/** Pregunta antes de guardar premios que suman más que el bote; si caben, sigue sin preguntar. */
export async function confirmOverPot(pot: number, handedOut: number) {
  if (handedOut <= pot) return true;
  return confirmAction({
    title: '¿Repartir más que el bote?',
    message: `Hay ${euros(pot)} y repartes ${euros(handedOut)}.`,
    confirmLabel: 'Repartir de todos modos',
  });
}
