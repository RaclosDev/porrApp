import React from 'react';
import { onlineManager } from '@tanstack/react-query';
import { whenOnline } from './connection';

/**
 * Tras un despliegue, los trozos de la versión anterior (`assets/Stats-<hash>.js`) dejan de existir. Una pestaña
 * abierta desde antes sigue pidiéndolos al cambiar de pantalla y la carga falla. Lo arregla recargar la página una
 * vez, que trae el índice nuevo. El margen evita un bucle de recargas si el fallo es otro (sin conexión, p. ej.).
 */
const RELOAD_KEY = 'porrapp:chunk-reload-at';
const MIN_RELOAD_GAP_MS = 30_000;
let reloading = false;

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return CHUNK_ERROR.test(message);
}

/** Recarga la página si no se ha hecho hace poco. Devuelve si la ha recargado. */
export function reloadForStaleChunk(): boolean {
  if (reloading) return true;
  // Sin conexión, recargar cambiaría la app por la página de error del navegador.
  if (navigator.onLine === false) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < MIN_RELOAD_GAP_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // Sin sessionStorage no hay forma de evitar el bucle: mejor enseñar el error.
    return false;
  }
  reloading = true;
  window.location.reload();
  return true;
}

/**
 * Lo que responde el servidor a una dirección de la API que no tiene. La app al día solo llama a
 * direcciones que existen: si llega, es que esta pestaña quedó abierta con una versión anterior a un
 * despliegue que retiró esa parte de la API.
 */
export const MISSING_ROUTE_MESSAGE = 'No se ha encontrado el recurso.';
const ROUTE_RELOAD_KEY = 'porrapp:route-reload-at';
/** Margen largo: si el fallo fuera de la versión actual, recargar no lo arregla y no debe repetirse. */
const MIN_ROUTE_RELOAD_GAP_MS = 10 * 60_000;
const WORKER_WAIT_MS = 4_000;

/** Busca la versión nueva y recarga, una vez como mucho cada diez minutos. */
export function reloadForMissingRoute(): void {
  if (reloading) return;
  try {
    const last = Number(sessionStorage.getItem(ROUTE_RELOAD_KEY) ?? 0);
    if (Date.now() - last < MIN_ROUTE_RELOAD_GAP_MS) return;
    sessionStorage.setItem(ROUTE_RELOAD_KEY, String(Date.now()));
  } catch {
    return;
  }
  reloading = true;
  void freshWorker().finally(() => window.location.reload());
}

/** Espera a que el service worker nuevo tome el control, para que la recarga no traiga el índice viejo. */
async function freshWorker(): Promise<void> {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  try {
    const registration = await workers.getRegistration();
    if (!registration) return;
    await registration.update();
    if (!registration.installing && !registration.waiting) return;
    await new Promise<void>((resolve) => {
      workers.addEventListener('controllerchange', () => resolve(), { once: true });
      window.setTimeout(resolve, WORKER_WAIT_MS);
    });
  } catch {
    // Sin red o sin service worker: se recarga igual.
  }
}

/**
 * Sin conexión no hay nada que arreglar recargando: la pantalla dice que no hay red y el trozo se vuelve a pedir
 * en cuanto la hay.
 */
async function loadWhenOnline<T>(factory: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await factory();
    } catch (error) {
      if (!isChunkLoadError(error) || navigator.onLine !== false) throw error;
      onlineManager.setOnline(false);
      await whenOnline();
      // Vite no vuelve a pedir una hoja de estilos que falló: sin recargar saldría sin estilo.
      if (/CSS/.test((error as Error).message)) throw error;
    }
  }
}

/** `React.lazy` que, si el trozo ya no existe tras un despliegue, recarga en vez de fallar. */
export const lazyPage: typeof React.lazy = (factory) =>
  React.lazy(() =>
    loadWhenOnline(factory).catch((error: unknown) => {
      // Mientras la página se recarga no se pinta nada: la promesa no se resuelve nunca.
      if (reloading || (isChunkLoadError(error) && reloadForStaleChunk()))
        return new Promise<never>(() => {});
      throw error;
    }),
  );

/**
 * Lo mismo para la precarga de Vite (CSS y dependencias de cada trozo). El error sigue su curso: `lazyPage` lo
 * recibe y espera a la recarga en vez de enseñarlo.
 */
export function installChunkReload(): void {
  window.addEventListener('vite:preloadError', () => {
    reloadForStaleChunk();
  });
}

/** Solo para tests. */
export function resetChunkReloadForTests(): void {
  reloading = false;
}
