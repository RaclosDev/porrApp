/** Prefijo con el que el servidor entrega la app al día (SpaPageController); lo quita index.html al arrancar. */
export const FRESH_PREFIX = '/api/abrir';

/**
 * Una dirección que esta versión no conoce puede ser de una más nueva: el service worker abre la app que
 * tiene guardada, aunque el servidor ya lleve otra. Dónde pedir la app al día para abrirla, o null si no
 * hay copia guardada, no hay red o ya es la del servidor (entonces la página no existe).
 */
export function freshVersionUrl({ pathname, search, hash }: Location = window.location) {
  if ('fresh' in document.documentElement.dataset) return null;
  if (!navigator.serviceWorker?.controller || !navigator.onLine) return null;
  return FRESH_PREFIX + pathname + search + hash;
}
