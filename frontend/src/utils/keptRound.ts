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

export function kept(name: string, group: string | null): string | null {
  const saved = (window.history.state as Record<string, Kept | undefined> | null)?.[name];
  return saved && saved.group === group && Date.now() - saved.at < MAX_AGE ? saved.label : null;
}

/** La jornada elegida en Ranking o en Jornadas. */
export const keepRound = (group: string | null, label: string | null) =>
  keep('round', group, label);
export const keptRound = (group: string | null) => kept('round', group);
