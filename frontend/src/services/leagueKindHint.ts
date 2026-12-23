import type { LeagueKind } from '../context/leagueKind';
import { LEAGUE_HINT_KEY } from './sessionHint';
import { safeLocal } from './safeStorage';

/**
 * Pista de la clase de la liga activa del arranque anterior. Solo sirve para empezar antes a pedir
 * el código y los datos de la pantalla mientras llega la liga de verdad: nunca decide qué se enseña
 * (eso lo dice `leagueKindOf` con lo que contesta el servidor) y se corrige en cuanto la liga llega.
 * No guarda nada de la liga: solo su id, una de tres clases y qué datos pide (`LeagueNeeds`).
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

/** Qué datos usa una liga de predicciones. Solo ids y sí o no: nada de lo que hay en la liga. */
export interface LeagueNeeds {
  /** Competición oficial; `null` si la liga tiene partidos propios. */
  competitionId: number | null;
  ranking: boolean;
  matchdays: boolean;
  /** La portada enseña la tabla de la competición. */
  standings?: boolean;
  /** La portada enseña los partidos que la liga ha elegido, no los de la competición. */
  ownRound?: boolean;
}

export function rememberLeagueHint(groupId: string, hint: LeagueHint, needs?: LeagueNeeds): void {
  try {
    safeLocal.setItem(LEAGUE_HINT_KEY, JSON.stringify({ groupId, kind: hint, needs }));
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

/** Lo que pedía esa liga la última vez; `null` si no se sabe. */
export function readLeagueNeeds(groupId: string): LeagueNeeds | null {
  if (readLeagueHint(groupId) !== 'other') return null;
  try {
    const { needs } = JSON.parse(safeLocal.getItem(LEAGUE_HINT_KEY) ?? '{}') as {
      needs?: Partial<LeagueNeeds>;
    };
    if (!needs || typeof needs !== 'object') return null;
    return {
      competitionId: typeof needs.competitionId === 'number' ? needs.competitionId : null,
      ranking: needs.ranking === true,
      matchdays: needs.matchdays === true,
      standings: needs.standings === true,
      ownRound: needs.ownRound === true,
    };
  } catch {
    return null;
  }
}
