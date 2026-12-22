import type { LeagueKind } from '../context/leagueKind';
import { LEAGUE_HINT_KEY } from './sessionHint';
import { safeLocal } from './safeStorage';

/**
 * Pista de la clase de la liga activa del arranque anterior. Solo sirve para empezar antes a pedir
 * el código y los datos de la pantalla mientras llega la liga de verdad: nunca decide qué se enseña
 * (eso lo dice `leagueKindOf` con lo que contesta el servidor) y se corrige en cuanto la liga llega.
 * No guarda nada de la liga: solo su id y una de tres clases.
 */
export type LeagueHint = 'poker' | 'scoreboard' | 'other';

const HINTS: readonly LeagueHint[] = ['poker', 'scoreboard', 'other'];

/** La pista que corresponde a una clase de liga; `null` mientras aún no se sabe (cargando, error, sin liga). */
export function leagueHintOf(kind: LeagueKind): LeagueHint | null {
  switch (kind) {
    case 'loading':
    case 'error':
    case 'none':
      return null;
    case 'poker':
    case 'scoreboard':
      return kind;
    default:
      return 'other';
  }
}

export function rememberLeagueHint(groupId: string, hint: LeagueHint): void {
  try {
    safeLocal.setItem(LEAGUE_HINT_KEY, JSON.stringify({ groupId, kind: hint }));
  } catch {
    /* almacenamiento lleno o bloqueado */
  }
}

/** La pista guardada para esa liga; la de otra liga, o una ilegible, no cuenta. */
export function readLeagueHint(groupId: string): LeagueHint | null {
  try {
    const raw = safeLocal.getItem(LEAGUE_HINT_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { groupId?: unknown; kind?: unknown } | null;
    if (!saved || typeof saved !== 'object' || saved.groupId !== groupId) return null;
    return HINTS.find((hint) => hint === saved.kind) ?? null;
  } catch {
    return null;
  }
}
