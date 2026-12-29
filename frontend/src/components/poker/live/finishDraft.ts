import type { BlindClock, PokerSession } from '../../../services/endpoints/poker';

/** «Finalizar torneo» a medias, para seguir en el mismo paso tras recargar. */
export interface FinishDraft {
  /** El reloj iba en marcha y lo paró este paso: al volver a la mesa, sigue. */
  stopped: boolean;
  /** Cómo quedó el reloj parado; null si aún no se sabe. */
  paused: BlindClock | null;
  countChips: boolean;
  stacks: Record<number, string>;
  /** La última vez que se había reabierto el torneo. */
  reopened?: number;
}

const keyOf = (sessionId: number) => `porrapp:finalizar-torneo:${sessionId}`;

/** El reloj sigue parado donde estaba: nadie lo ha tocado desde otro móvil. */
export const sameStop = (now: BlindClock | null, then: BlindClock | null) =>
  now?.endsAt == null && now?.level === then?.level && now?.remainingMs === then?.remainingMs;

/** Cuándo se reabrió por última vez: solo queda en el registro de cambios, con el texto del servidor. */
export const reopenedAt = ({ edits }: PokerSession) =>
  edits?.filter(({ text }) => text === 'reabrió el torneo').at(-1)?.at;

/** Lo que quedó a medias, salvo que la mesa haya seguido jugando o se haya cerrado y reabierto. */
export function loadFinish(session: PokerSession): FinishDraft | null {
  const { id, clock } = session;
  try {
    const saved = JSON.parse(sessionStorage.getItem(keyOf(id)) ?? 'null') as FinishDraft | null;
    if (!saved?.stacks || clock?.endsAt != null) return null;
    if (saved.reopened !== reopenedAt(session)) return null;
    return !saved.paused || sameStop(clock, saved.paused) ? saved : null;
  } catch {
    return null;
  }
}

export function saveFinish(sessionId: number, draft: FinishDraft): void {
  try {
    sessionStorage.setItem(keyOf(sessionId), JSON.stringify(draft));
  } catch {
    // Sin almacenamiento, dura lo que dure la página.
  }
}

export function clearFinish(sessionId: number): void {
  try {
    sessionStorage.removeItem(keyOf(sessionId));
  } catch {
    // Nada que borrar.
  }
}
