import { serverNow } from '../services/serverClock';

/**
 * Cuándo se eligió algo que aún no se ha enviado: `at` con la hora del servidor; `device` con la del
 * dispositivo, si entonces no se sabía la otra (la app se abrió sin red).
 */
export interface Choice {
  at?: number;
  device?: number;
}

export function chosenNow(): Choice {
  const now = serverNow();
  return now === null ? { device: Date.now() } : { at: now };
}

/** Hora del servidor a la que se eligió. Sin ella si no se sabe o cae en el futuro: el reloj estaba mal. */
export function chosenTime(choice: Choice | undefined): number | undefined {
  const now = serverNow();
  if (now === null || !choice) return undefined;
  const at = choice.at ?? (choice.device && choice.device + now - Date.now());
  return at && at <= now ? at : undefined;
}

/** Se eligió después de lo guardado (`saved`: cuándo se eligió eso; sin dato, no se puede saber). */
export const chosenLater = (choice: Choice | undefined, saved: number | null | undefined) =>
  saved != null && (chosenTime(choice) ?? -1) > saved;

/** La hora que se manda con lo que se envía tarde; lo recién elegido no la necesita. */
export function lateChoice(choice: Choice | undefined): { chosenAt?: number } {
  const at = chosenTime(choice);
  return at && (serverNow() ?? at) - at > 60_000 ? { chosenAt: at } : {};
}
