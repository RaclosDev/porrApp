import type { LifeTool } from './tableTools';

export interface LifeSeat {
  life: number;
  poison: number;
  /** Daño de cada comandante: `lado` o `lado:2` si lleva pareja. */
  hits: Record<string, number>;
  /** Veces que ha vuelto a lanzar a su comandante. */
  casts: number;
  /** Lleva dos comandantes. */
  partners?: boolean;
  /** Se ha dicho «Seguir» con esto en el contador: no se vuelve a preguntar mientras no cambie. */
  spared?: string;
}

export interface LifeState {
  seats: Record<number, LifeSeat>;
  starter: number | null;
  monarch: number | null;
  /** Los apuntes que había tras la última caída: deshacerla borra ese apunte. */
  fell?: number;
  log: { text: string; key: string; at: number }[];
}

const POISON_OUT = 10;
const HITS_OUT = 21;

const fresh = (start: number): LifeSeat => ({ life: start, poison: 0, hits: {}, casts: 0 });

export const newGame = (
  ids: number[],
  startOf: (id: number) => number,
  starter: number | null = null,
  before?: LifeState,
): LifeState => ({
  seats: Object.fromEntries(
    ids.map((id) => [id, { ...fresh(startOf(id)), partners: before?.seats[id]?.partners }]),
  ),
  starter,
  monarch: null,
  log: [],
});

/** Por qué cae alguien, o null si sigue en pie. */
export function outBy(seat: LifeSeat, tool: LifeTool): string | null {
  if (tool.score) return null;
  if (tool.goal === undefined && seat.life <= 0) return 'Sin vidas';
  if (tool.poison && seat.poison >= POISON_OUT) return `${POISON_OUT} de veneno`;
  if (Object.values(seat.hits).some((hits) => hits >= HITS_OUT)) return `${HITS_OUT} de comandante`;
  return null;
}

/** La foto de lo que tiene, para saber si ha cambiado algo desde que se dijo «Seguir». */
export const footprint = ({ life, poison, hits }: LifeSeat) => JSON.stringify([life, poison, hits]);

/** Dentro de este rato, los toques seguidos en lo mismo son un solo renglón del historial. */
const SAME_MOVE_MS = 2500;

function noted(state: LifeState, key: string, text: string, at = Date.now()): LifeState {
  const last = state.log[0];
  const same = last?.key === key && at - last.at < SAME_MOVE_MS;
  // «40 → 38» y otro toque es «40 → 37», no dos renglones.
  const line = same ? text.replace(/: \S+ →/, last.text.match(/: \S+ →/)?.[0] ?? '$&') : text;
  return {
    ...state,
    log: [{ key, text: line, at }, ...state.log.slice(same ? 1 : 0)].slice(0, 60),
  };
}

const withSeat = (state: LifeState, id: number, seat: Partial<LifeSeat>): LifeState => ({
  ...state,
  seats: { ...state.seats, [id]: { ...state.seats[id], ...seat } },
});

export function changeLife(
  state: LifeState,
  id: number,
  delta: number,
  name: string,
  tool: LifeTool,
) {
  const { life } = state.seats[id];
  const next = tool.goal === undefined && !tool.score ? life + delta : Math.max(0, life + delta);
  return noted(withSeat(state, id, { life: next }), `life-${id}`, `${name}: ${life} → ${next}`);
}

/** El daño de comandante también es daño: baja la vida a la vez. */
export function hitBy(state: LifeState, id: number, from: string, delta: number, name: string) {
  const seat = state.seats[id];
  const hits = seat.hits[from] ?? 0;
  const next = Math.max(0, hits + delta);
  if (next === hits) return state;
  return noted(
    withSeat(state, id, { life: seat.life - (next - hits), hits: { ...seat.hits, [from]: next } }),
    `hit-${id}-${from}`,
    `${name}, daño de comandante: ${hits} → ${next}`,
  );
}

export function changeCounter(
  state: LifeState,
  id: number,
  counter: 'poison' | 'casts',
  delta: number,
  name: string,
) {
  const value = state.seats[id][counter];
  const next = Math.max(0, value + delta);
  if (next === value) return state;
  const what = counter === 'poison' ? 'veneno' : 'comandante lanzado';
  return noted(
    withSeat(state, id, { [counter]: next }),
    `${counter}-${id}`,
    `${name}, ${what}: ${value} → ${next}`,
  );
}

/** Todos los rivales en pie pierden 1; al drenar, quien lo hace gana 1, sean los que sean. */
export function hitRivals(
  state: LifeState,
  id: number,
  rivals: number[],
  drain: boolean,
  name: string,
) {
  let next = state;
  rivals.forEach((rival) => {
    next = withSeat(next, rival, { life: next.seats[rival].life - 1 });
  });
  if (drain) next = withSeat(next, id, { life: next.seats[id].life + 1 });
  return noted(
    next,
    `${drain ? 'drain' : 'all'}-${id}-${Date.now()}`,
    `${name} quita 1 a cada rival${drain ? ' y gana 1' : ''}`,
  );
}

export const spare = (state: LifeState, ids: number[]) =>
  ids.reduce((next, id) => withSeat(next, id, { spared: footprint(next.seats[id]) }), state);

export const togglePartners = (state: LifeState, id: number) =>
  withSeat(state, id, { partners: !state.seats[id].partners });

/** Quien cae suelta la corona. */
export const markFall = (state: LifeState, fallen: number[], names: string, entries: number) =>
  noted(
    {
      ...state,
      fell: entries,
      monarch: state.monarch !== null && fallen.includes(state.monarch) ? null : state.monarch,
    },
    `fall-${entries}`,
    `Fuera: ${names}`,
  );

/** Con cuánto empieza alguien, antes de que haya pasado nada. */
export const startWith = (state: LifeState, id: number, life: number) =>
  withSeat(state, id, { life });
