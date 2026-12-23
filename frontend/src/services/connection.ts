import { useSyncExternalStore } from 'react';
import { onlineManager, type QueryOptions } from '@tanstack/react-query';
import { isApiError } from './apiError';

/** Resuelve cuando hay red; al momento si ya la hay. */
export function whenOnline(): Promise<void> {
  if (onlineManager.isOnline()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = onlineManager.subscribe((online) => {
      if (!online) return;
      stop();
      resolve();
    });
  });
}

/**
 * Pide los datos cuando haya red. Un corte confirmado (la petición ha fallado y el navegador dice que
 * no hay conexión) también espera en vez de contar como error. `navigator.onLine` por sí solo no
 * basta: hay equipos con red en los que dice que no la hay.
 */
async function fetchWhenOnline<T>(fetchData: () => T | Promise<T>): Promise<T> {
  for (;;) {
    await whenOnline();
    try {
      return await fetchData();
    } catch (error) {
      if (!isApiError(error, 0) || navigator.onLine !== false) throw error;
      onlineManager.setOnline(false);
    }
  }
}

/**
 * Sin red, una consulta sigue «cargando» hasta que vuelve. TanStack Query la dejaría en pausa, y en
 * pausa no está ni cargando ni con error: las pantallas lo leían como que no hay datos.
 */
export const waitForNetwork: NonNullable<QueryOptions['behavior']> = {
  onFetch: (context) => {
    const { fetchFn } = context;
    context.fetchFn = () => fetchWhenOnline(fetchFn);
  },
};

/** «Reintentar» sin conexión: lo que espera la red se vuelve a pedir y, si sigue sin haberla, vuelve a esperar. */
export const retryConnection = () => onlineManager.setOnline(true);

const subscribe = (listener: () => void) => onlineManager.subscribe(listener);

/** Si hay conexión, según lo que sabe TanStack Query. */
export const useOnline = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => onlineManager.isOnline(),
    () => true,
  );
