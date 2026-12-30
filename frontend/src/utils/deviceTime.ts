/** Zona horaria del dispositivo («America/Mexico_City»); vacía si el navegador no la dice. */
export const deviceTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';

/** Una fecha como la escribe un `datetime-local` (`YYYY-MM-DDTHH:mm`), en la hora del dispositivo. */
export function toLocalInput(date: string | Date | null | undefined): string {
  if (!date) return '';
  const instant = new Date(date);
  return new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

/** Lo escrito en un `datetime-local` como instante (ISO), o null si está vacío. */
export const localToIso = (local: string): string | null =>
  local ? new Date(local).toISOString() : null;
