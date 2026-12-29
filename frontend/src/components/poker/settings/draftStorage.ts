import type { PokerSettings } from '../../../services/endpoints/poker';
import type { Schedule } from './settingsDraft';

/** «Preparar torneo» a medias: lo escrito en los tres pasos y por cuál se iba. */
export interface SavedDraft {
  schedule: Schedule;
  draft: PokerSettings;
  anteEnabled: boolean;
  templateId?: number;
  showPoints: boolean;
  step: number;
  /** Pasos que se dejaron con alguna casilla mal. */
  wrong?: number[];
}

/** Clave del borrador: por liga y por jugador, para que otra cuenta en la misma pestaña no lo vea. */
export const draftKeyOf = (leagueId: number, myPlayerId: number | null) =>
  `porrapp:preparar-torneo:${leagueId}:${myPlayerId}`;

/** Una casilla vacía (`NaN`), que JSON guardaría como null: «0» o «Sin límite» al volver. */
const EMPTY = '\0';

export function loadDraft(key: string | undefined): SavedDraft | null {
  if (!key) return null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null', (_, value: unknown) =>
      value === EMPTY ? NaN : value,
    ) as SavedDraft | null;
    return saved?.schedule && saved.draft?.levels?.length && saved.draft.prizeShares ? saved : null;
  } catch {
    return null;
  }
}

export function saveDraft(key: string, draft: SavedDraft): void {
  try {
    sessionStorage.setItem(
      key,
      JSON.stringify(draft, (_, value: unknown) => (Number.isNaN(value) ? EMPTY : value)),
    );
  } catch {
    // Sin almacenamiento, el borrador dura lo que dure la página.
  }
}

/** Un torneo nuevo que ya se ha mandado, aunque no haya llegado la respuesta. */
export interface Opening {
  /** La visita al formulario (`location.key`): recargar la conserva; volver a abrirlo es otro torneo. */
  visit: string;
  /** Clave del envío: la misma en cada reintento. */
  key: string;
  /** Torneos que ya había. */
  before: number[];
  /** Lo que se ha mandado cada vez, sin repetir. */
  sent: string[];
}

const openingKey = (key: string) => `${key}:envio`;

export function loadOpening(key: string, visit: string): Opening | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(openingKey(key)) ?? 'null') as Opening | null;
    return saved?.visit === visit && saved.key ? saved : null;
  } catch {
    return null;
  }
}

export function saveOpening(key: string, opening: Opening): void {
  try {
    sessionStorage.setItem(openingKey(key), JSON.stringify(opening));
  } catch {
    // Sin almacenamiento, el reintento solo es el mismo torneo mientras no se recargue.
  }
}

export function clearDraft(key: string | undefined): void {
  if (!key) return;
  try {
    sessionStorage.removeItem(openingKey(key));
    sessionStorage.removeItem(key);
  } catch {
    // Nada que borrar.
  }
}
