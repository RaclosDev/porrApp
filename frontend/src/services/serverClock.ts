/**
 * Diferencia entre el reloj del servidor y el de este dispositivo, sacada de la cabecera `Date` de
 * las respuestas. La fecha llega siempre algo tarde (red y segundos enteros), así que la hora
 * calculada va un poco por detrás de la real: nunca adelanta un cierre.
 */
let offsetMs: number | null = null;

export function noteServerDate(header: string | null | undefined): void {
  const date = header ? Date.parse(header) : NaN;
  if (!Number.isNaN(date)) offsetMs = date - Date.now();
}

/** Hora del servidor en milisegundos, o null si aún no se sabe. */
export const serverNow = (): number | null => (offsetMs === null ? null : Date.now() + offsetMs);

/** Solo para tests. */
export function resetServerClockForTests(): void {
  offsetMs = null;
}
