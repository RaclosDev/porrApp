import { onlineManager, QueryClient, type Query } from '@tanstack/react-query';
import { isApiError } from './apiError';

const BASE_DELAY_MS = 3_000;
const MAX_DELAY_MS = 60_000;
/** Veces que se repite una consulta que falla con el servidor vivo: su problema no es un corte. */
const MAX_TRIES = 2;
/** Público, sin base de datos ni cupo: solo dice si el servidor ya contesta. */
const PROBE_URL = '/actuator/health/liveness';

/** Un fallo que se pasa solo: sin respuesta, tiempo agotado, servidor reiniciándose o cupo agotado. */
const isPassing = (error: unknown): boolean =>
  isApiError(error) && (error.status === 0 || error.status >= 500 || error.status === 429);

/** Lo que se ha quedado con error; si se está pidiendo, ya va de camino. */
const isStuck = (query: Query): boolean =>
  query.state.status === 'error' &&
  query.state.fetchStatus === 'idle' &&
  isPassing(query.state.error);

/** Se dobla hasta un minuto, con parte al azar para que no vuelvan todos a la vez. */
const delayFor = (attempt: number, limited: boolean): number =>
  limited
    ? MAX_DELAY_MS * (1 + Math.random() * 0.3)
    : Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt) * (0.75 + Math.random() / 2);

async function serverAnswers(): Promise<boolean> {
  try {
    const res = await fetch(PROBE_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout?.(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Repite una consulta sin tocar la pantalla. Repetirla en la caché de la app, si nunca llegó a tener
 * datos, la pone otra vez «cargando» y lo que ya se ve se cambia por el esqueleto: se pide aparte y
 * solo se guarda si sale bien.
 */
async function retryQuietly(client: QueryClient, query: Query): Promise<void> {
  const { queryFn } = query.options;
  const paged = 'initialPageParam' in query.options;
  if (query.state.data !== undefined || typeof queryFn !== 'function' || paged) {
    await client.refetchQueries({ predicate: (other) => other === query });
    return;
  }
  const aside = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    const data = await aside.fetchQuery({ queryKey: query.queryKey, queryFn });
    // Mientras tanto pudo cerrarse la sesión o cambiar de liga: solo si la consulta sigue ahí y con su error.
    if (client.getQueryCache().get(query.queryHash) === query && query.state.status === 'error')
      client.setQueryData(query.queryKey, data);
  } catch (error) {
    // Otro fallo distinto (ya no es de la liga, sin permiso, cupo agotado): la app tiene que enterarse.
    if (isApiError(error) && error.status >= 400 && error.status < 500)
      await client.refetchQueries({ predicate: (other) => other === query });
  } finally {
    aside.clear();
  }
}

/**
 * Lo que falla por un corte del servidor se vuelve a pedir solo cuando este contesta. Mientras tanto
 * se pregunta con una petición ligera, así la pantalla de error no parpadea ni se repiten todas las
 * consultas en cada intento. Solo lecturas (consultas); las acciones no se repiten nunca.
 */
export function startAutoRecover(client: QueryClient): () => void {
  const cache = client.getQueryCache();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let limitedUntil = 0;
  let checking = false;
  let tries = new WeakMap<Query, number>();

  const canRetry = (query: Query) => isStuck(query) && (tries.get(query) ?? 0) < MAX_TRIES;
  const stuck = () => cache.findAll({ type: 'active', predicate: canRetry });

  const schedule = () => {
    if (timer !== undefined || checking) return;
    const failed = stuck();
    if (failed.length === 0) {
      attempt = 0;
      return;
    }
    const limited = failed.some((query) => isApiError(query.state.error, 429));
    const delay = delayFor(attempt, limited);
    if (limited) limitedUntil = Date.now() + delay;
    timer = setTimeout(() => void check(), delay);
  };

  const check = async () => {
    clearTimeout(timer);
    timer = undefined;
    // Oculta o sin red no se pregunta: se hará al volver.
    if (checking || document.hidden || !onlineManager.isOnline()) return;
    checking = true;
    attempt++;
    try {
      if (stuck().length > 0 && (await serverAnswers())) {
        const failed = stuck();
        failed.forEach((query) => tries.set(query, (tries.get(query) ?? 0) + 1));
        await Promise.all(failed.map((query) => retryQuietly(client, query)));
      }
    } finally {
      checking = false;
      schedule();
    }
  };

  const now = () => {
    tries = new WeakMap();
    if (stuck().length > 0 && Date.now() >= limitedUntil) void check();
    else schedule();
  };
  const onVisible = () => {
    if (!document.hidden) now();
  };

  const stopCache = cache.subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'error') schedule();
  });
  const stopOnline = onlineManager.subscribe((online) => {
    if (online) now();
  });
  document.addEventListener('visibilitychange', onVisible);
  schedule();

  return () => {
    clearTimeout(timer);
    stopCache();
    stopOnline();
    document.removeEventListener('visibilitychange', onVisible);
  };
}
