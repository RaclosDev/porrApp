import type { PactPoints, PokerPayout } from '../../services/endpoints/poker';

/** Redondeo del dinero sugerido si el torneo no fija otro: 1 €. */
export const DEFAULT_ROUNDING_CENTS = 100;

/** Cuánto más se lleva cada puesto que el siguiente en el reparto según entradas (igual que el servidor). */
const PRIZE_STEP_UP = 1.45;

/** Puntos por estar en un torneo con reparto según entradas. */
export const POINTS_FOR_PLAYING = 1;

/** Entradas del torneo: la inscripción de cada jugador más sus recompras y add-ons. */
export function entryCount(entries: { rebuys: number; addOns: number }[]) {
  return entries.reduce((sum, entry) => sum + 1 + entry.rebuys + entry.addOns, 0);
}

/** Parte del bote de cada puesto: cada uno se lleva un 45 % más que el siguiente. */
export function sharesByEntries(places: number) {
  const weights = Array.from(
    { length: places },
    (_, index) => PRIZE_STEP_UP ** (places - 1 - index),
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => weight / total);
}

/**
 * Qué tanto por ciento del bote es cada premio según entradas, como sale ya redondeado a euros; sin bote
 * todavía, la parte que le tocará.
 */
export function prizePercents(prizes: number[], potCents: number) {
  return potCents > 0
    ? prizes.map((prize) => Math.round((prize / potCents) * 100))
    : sharesByEntries(prizes.length).map((share) => Math.round(share * 100));
}

/**
 * Puntos enteros por puesto: uno por entrada, repartidos con los mismos porcentajes que el dinero. El
 * ganador siempre se lleva más que el segundo: 3 y 1 con cuatro entradas, no 2 y 2 (igual que el servidor).
 */
export function pointsByEntries(entries: number, places: number) {
  const points = roundToStep(
    sharesByEntries(places).map((share) => entries * share),
    1,
  );
  if (places > 1 && points[0] === points[1] && points[1] > 0) {
    points[0]++;
    points[1]--;
  }
  return points;
}

/** Puntos de la liga por puesto, en centésimas (igual que el servidor): siempre suman 9. */
export function pointsScale(prizePlaces: number) {
  if (prizePlaces <= 1) return [900];
  if (prizePlaces === 2) return [500, 400];
  return [500, 300, 100];
}

/** Puntos enteros de cada puesto premiado: los elegidos o, si no hay, la escala de siempre. */
export function placePoints(prizePlaces: number, custom?: number[] | null) {
  const base = custom ?? pointsScale(prizePlaces).map((points) => points / 100);
  return Array.from({ length: prizePlaces }, (_, index) => base[index] ?? 0);
}

/**
 * ICM de Malmuth-Harville: lo que «vale» cada montón de fichas repartiendo `prizes` (del 1.º en
 * adelante). La probabilidad de quedar primero es la parte de las fichas, y así hacia abajo.
 */
export function icm(stacks: number[], prizes: number[]) {
  const count = stacks.length;
  const total = stacks.reduce((sum, chips) => sum + chips, 0);
  if (count === 0) return [];
  if (total <= 0)
    return stacks.map(() => prizes.slice(0, count).reduce((s, p) => s + p, 0) / count);
  const memo = new Map<number, number[]>();
  const places = Math.min(prizes.length, count);

  function equity(used: number, depth: number): number[] {
    const result = new Array<number>(count).fill(0);
    if (depth >= places) return result;
    const cached = memo.get(used);
    if (cached) return cached;
    let left = 0;
    for (let i = 0; i < count; i++) if (!(used & (1 << i))) left += stacks[i];
    for (let i = 0; i < count; i++) {
      if (used & (1 << i)) continue;
      // Sin fichas, todos los que quedan reparten por igual.
      const chance = left > 0 ? stacks[i] / left : 1 / (count - depth);
      if (chance === 0) continue;
      result[i] += chance * prizes[depth];
      const rest = equity(used | (1 << i), depth + 1);
      for (let j = 0; j < count; j++) result[j] += chance * rest[j];
    }
    memo.set(used, result);
    return result;
  }
  return equity(0, 0);
}

/**
 * Redondea cada parte a múltiplos de `step` sin pasarse del total redondeado: primero hacia abajo y
 * luego los pasos que quedan, a los que más perdieron al redondear.
 */
export function roundToStep(values: number[], step: number) {
  const floors = values.map((value) => Math.floor(value / step + 1e-9) * step);
  const budget = Math.floor(values.reduce((sum, value) => sum + value, 0) / step + 1e-9) * step;
  let spare = Math.round((budget - floors.reduce((sum, value) => sum + value, 0)) / step);
  const order = values
    .map((value, index) => ({ index, lost: value - floors[index] }))
    .sort((a, b) => b.lost - a.lost || a.index - b.index);
  for (const { index } of order) {
    if (spare <= 0) break;
    floors[index] += step;
    spare--;
  }
  return floors;
}

/** Cada parte redondeada hacia abajo: lo que no llega a un paso queda en el bote como sobrante. */
export function floorToStep(values: number[], step: number) {
  return values.map((value) => Math.floor(value / step + 1e-9) * step);
}

/** Partes iguales redondeadas hacia abajo: nadie se lleva más que otro y el resto sobra. */
export function equalSplit(total: number, count: number, step: number) {
  const each = Math.floor(total / count / step + 1e-9) * step;
  return new Array<number>(count).fill(each);
}

/** Jugador al cerrar: su puesto, con quién empata y, si sigue en la mesa y pactan, sus fichas. */
export interface PayoutStanding {
  place: number;
  playerId: number;
  tied: number[];
  chips?: number;
}

export type MoneySplit = 'ICM' | 'EQUAL';

/**
 * Reparto sugerido al cerrar. Los eliminados cobran su puesto redondeado; si varios siguen en la mesa
 * (pacto), se reparten los premios de sus puestos por ICM o a partes iguales. Los empates sin pacto
 * comparten lo de sus puestos. El dinero se redondea hacia abajo y lo que no llega se suma al primero
 * (ver `withRest`): el bote se propone entero y solo sobra si quien cierra pone otras cantidades.
 */
export function suggestPayouts(
  standings: PayoutStanding[],
  prizes: number[],
  options: {
    pot: number;
    step: number;
    money: MoneySplit;
    points: PactPoints;
    prizePoints?: number[] | null;
    /** Puntos que se lleva cada jugador por presentarse, además de los de su puesto. */
    forPlaying?: number;
  },
): PokerPayout[] {
  const scale = placePoints(prizes.length, options.prizePoints).map((points) => points * 100);
  const sumOf = (list: number[], from: number, count: number) =>
    list.slice(from, from + count).reduce((sum, value) => sum + value, 0);
  const result = new Map<number, { prizeCents: number; points: number }>();

  const pact = standings.filter((row) => row.chips !== undefined);
  if (pact.length > 1) {
    const stacks = pact.map((row) => row.chips ?? 0);
    const money = sumOf(prizes, 0, pact.length);
    const points = sumOf(scale, 0, pact.length);
    const cash =
      options.money === 'ICM'
        ? floorToStep(icm(stacks, prizes.slice(0, pact.length)), options.step)
        : equalSplit(money, pact.length, options.step);
    const pts =
      options.points === 'ICM'
        ? roundToStep(icm(stacks, scale.slice(0, pact.length)), 1)
        : equalSplit(points, pact.length, 1);
    pact.forEach((row, index) =>
      result.set(row.playerId, { prizeCents: cash[index], points: pts[index] }),
    );
  }

  for (const row of standings) {
    if (result.has(row.playerId)) continue;
    const count = row.tied.length;
    const money = sumOf(prizes, row.place - 1, count);
    const points = sumOf(scale, row.place - 1, count);
    result.set(row.playerId, {
      prizeCents: equalSplit(money, count, options.step)[0],
      points: equalSplit(points, count, 1)[0],
    });
  }

  return withRest(
    standings,
    standings.map((row) => {
      const payout = result.get(row.playerId) ?? { prizeCents: 0, points: 0 };
      return {
        playerId: row.playerId,
        prizeCents: payout.prizeCents,
        points: payout.points / 100 + (options.forPlaying ?? 0),
      };
    }),
    options.pot,
  );
}

/**
 * Suma al primero lo que quedó del bote al redondear. Si pactan o empatan en cabeza, a quien más fichas
 * tenga; y si también empatan a fichas (o no se contaron), se lo parten en céntimos.
 */
function withRest(standings: PayoutStanding[], payouts: PokerPayout[], pot: number) {
  const rest = pot - payouts.reduce((sum, payout) => sum + payout.prizeCents, 0);
  if (rest <= 0) return payouts;
  const pact = standings.filter((row) => row.chips !== undefined);
  const heads = pact.length > 1 ? pact : standings.filter((row) => row.place === 1);
  const most = Math.max(...heads.map((row) => row.chips ?? 0));
  const winners = heads.filter((row) => (row.chips ?? 0) === most).map((row) => row.playerId);
  return payouts.map((payout) => {
    const index = winners.indexOf(payout.playerId);
    if (index < 0) return payout;
    const share = Math.floor(rest / winners.length) + Number(index < rest % winners.length);
    return { ...payout, prizeCents: payout.prizeCents + share };
  });
}
