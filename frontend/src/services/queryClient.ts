import { QueryClient } from '@tanstack/react-query';
import { isApiError } from './apiError';
import { waitForNetwork } from './connection';

/** Reintentos de una consulta que falla (los de `retry: 1` de siempre). */
const MAX_RETRIES = 1;

/**
 * Un 4xx (salvo 408) es la respuesta del servidor a esta petición y repetirla da lo mismo: un
 * 400, un 403 o un 404 no mejoran solos. Se reintentan los fallos que sí pueden pasar: sin red, tiempo
 * agotado, 5xx y «petición lenta». Con «demasiadas peticiones» hay que esperar: lo hace `autoRecover`.
 */
export const shouldRetryQuery = (failureCount: number, error: unknown): boolean => {
  if (failureCount >= MAX_RETRIES) return false;
  if (!isApiError(error)) return true;
  const { status } = error;
  return status < 400 || status >= 500 || status === 408;
};

/** Caché de consultas de la app. Es un módulo para que `logout()` pueda vaciarla. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: shouldRetryQuery,
      staleTime: 300_000,
      // Sin red las consultas esperan «cargando» (`waitForNetwork`), no en pausa.
      networkMode: 'always',
      refetchOnReconnect: true,
      behavior: waitForNetwork,
    },
    // Sin red, una acción falla y se dice. En pausa se quedaba «Guardando…» y salía sola más tarde, o nunca.
    mutations: { networkMode: 'always' },
  },
});
