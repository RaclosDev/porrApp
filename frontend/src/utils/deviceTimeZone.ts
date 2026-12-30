/** Zona horaria del dispositivo («America/Mexico_City»); vacía si el navegador no la dice. */
export const deviceTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
