/** Formato común a todas las clases de liga: fechas de día y plurales. */

/** Fecha local en formato AAAA-MM-DD, el que guardan torneos y quedadas. */
export const isoDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');

/** El día de hoy, en la hora local, como AAAA-MM-DD. */
export const todayIso = () => isoDay(new Date());

/** «2026-12-05» como fecha local, sin el salto de día que daría leerla en UTC. */
export const parseIsoDay = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const longDayFormat = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** «viernes, 5 de diciembre»: el día de una quedada o de un torneo, sin año. */
export const longDay = (date: Date) => longDayFormat.format(date);

/** «1 partida», «3 partidas». */
export const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;
