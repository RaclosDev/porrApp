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

/** Lo que se sabía guardado al empezar a cambiarlo y lo que se intentó enviar sin confirmar. */
interface Attempts {
  base: string;
  /** Fecha de lo guardado en `base`; cero si no había nada. */
  baseAt?: number;
  sent?: string[];
}

/**
 * Un envío se quedó sin respuesta y en el servidor vuelve a estar lo de antes, guardado después: llegó, y en otro
 * dispositivo se deshizo. Si cambió algo más no se puede saber, y se envía lo de aquí.
 */
export const undoneElsewhere = (
  { base, baseAt, sent }: Attempts,
  server: string,
  saved: number | null | undefined,
): boolean =>
  baseAt !== undefined &&
  (saved ?? 0) > baseAt &&
  server === base &&
  Boolean(sent?.length) &&
  // Si la vuelta a lo de antes también salió de aquí, no hubo otro dispositivo.
  !sent?.includes(base);

/** Se eligió antes de lo guardado; si no se sabe la hora, no cuenta. */
export const chosenBefore = (choice: Choice | undefined, saved: number | null | undefined) =>
  (chosenTime(choice) ?? Infinity) < (saved ?? 0);

/** La hora que se manda con lo que se envía tarde; lo recién elegido no la necesita. */
export function lateChoice(choice: Choice | undefined): { chosenAt?: number } {
  const at = chosenTime(choice);
  return at && (serverNow() ?? at) - at > 60_000 ? { chosenAt: at } : {};
}
