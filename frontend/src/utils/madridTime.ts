/** Hora «de pared» de España, para lo que va con el día de Madrid sea cual sea el dispositivo. */
const MADRID = 'Europe/Madrid';

const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: MADRID,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** La hora de pared de Madrid en ese instante, como si fuera UTC (ms). */
const madridWallAsUtc = (instant: number): number => {
  const p: Record<string, string> = {};
  for (const { type, value } of parts.formatToParts(new Date(instant))) p[type] = value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
};

/** `YYYY-MM-DDTHH:mm` de ese instante en hora de Madrid, el formato de un `datetime-local`. */
export function toMadridLocal(instant: Date | number = new Date()): string {
  return new Date(madridWallAsUtc(new Date(instant).getTime())).toISOString().slice(0, 16);
}
