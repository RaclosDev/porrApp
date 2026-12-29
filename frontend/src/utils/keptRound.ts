import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { patchPageState } from '../services/dialogHistory';

/**
 * Lo elegido en una pantalla (la jornada, un torneo, una pestaña), guardado en su entrada del historial: al volver
 * atrás o recargar se abre igual, y al entrar de nuevo desde el menú, como siempre.
 */
const MAX_AGE = 30 * 60_000;

interface Kept {
  group: string;
  label: string;
  at: number;
}

/** Guarda lo elegido con un nombre propio de la pantalla; `null` lo olvida. */
export function keep(name: string, group: string | null, label: string | null): void {
  patchPageState({ [name]: group && label ? { group, label, at: Date.now() } : undefined });
}

const valid = (saved: Kept | undefined, group: string | null) =>
  saved && saved.group === group && Date.now() - saved.at < MAX_AGE ? saved.label : null;

export const kept = (name: string, group: string | null): string | null =>
  valid((window.history.state as Record<string, Kept | undefined> | null)?.[name], group);

/** La jornada elegida en Ranking o en Jornadas. */
export const keepRound = (group: string | null, label: string | null) =>
  keep('round', group, label);
export const keptRound = (group: string | null) => kept('round', group);

/**
 * Recuerda la jornada elegida mientras la pantalla esté abierta, también si cambia su dirección (`replace`), que
 * reescribe la entrada del historial. `null` la olvida; `undefined`, aún no se sabe y no se toca nada.
 */
export function useKeepRound(group: string | null, label: string | null | undefined): void {
  const { key } = useLocation();
  useEffect(() => {
    if (label !== undefined && keptRound(group) !== label) keepRound(group, label);
  }, [key, group, label]);
}

/** La jornada que venía con {@link carryRound}. */
export const carriedRound = (state: unknown, group: string | null): string | null =>
  valid((state as { carried?: Kept } | null)?.carried, group);

/**
 * El estado con el que una temporada completa cambia de fase. La dirección se reescribe y con ella se iría la
 * jornada elegida; si las jornadas no están abiertas (se recargó en otra fase), nadie más la repondría.
 */
export function carryRound(state: unknown, group: string | null): { carried: Kept } | undefined {
  const label = keptRound(group) ?? carriedRound(state, group);
  return group && label ? { carried: { group, label, at: Date.now() } } : undefined;
}

/** Lo que traía el enlace (jornada, persona), si no es de otra liga: tras cambiar de liga se puede volver atrás. */
export function stateIn(state: unknown, group: string | null): unknown {
  const from = (state as { group?: unknown } | null)?.group;
  return from === undefined || from === group ? state : null;
}
