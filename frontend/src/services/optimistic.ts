import type { QueryClient, QueryKey } from '@tanstack/react-query';

/** Un cambio de una consulta: recibe lo que hay en la caché y devuelve cómo quedaría. */
export interface OptimisticUpdate<T> {
  queryKey: QueryKey;
  update: (data: T) => T;
}

/** El cambio ya pintado, a la espera de lo que conteste el servidor. */
export interface OptimisticChange {
  /** El servidor ha rechazado el cambio: la consulta vuelve a lo que tenía y se pide de nuevo. */
  rollback: () => void;
  /** El servidor ha aceptado el cambio: deja de protegerlo; lo que llegue después ya es la verdad. */
  release: () => void;
}

type Guard = (data: unknown) => unknown;

/** Cambios pintados que aún esperan al servidor, por cliente y por consulta (su `queryHash`). */
const pendingByClient = new WeakMap<QueryClient, Map<string, Set<Guard>>>();

function pendingOf(client: QueryClient) {
  const existing = pendingByClient.get(client);
  if (existing) return existing;
  const pending = new Map<string, Set<Guard>>();
  pendingByClient.set(client, pending);
  // Un aviso del WebSocket (o cualquier otra invalidación) puede pedir la consulta mientras el
  // servidor aún no ha aplicado el cambio, y lo que llega todavía no lo trae. Cada respuesta de esas
  // se vuelve a pintar con el cambio, para que no «resucite» lo borrado ni lo duplique.
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success' || event.action.manual) return;
    const guards = pending.get(event.query.queryHash);
    if (!guards?.size) return;
    client.setQueryData(event.query.queryKey, (current: unknown) =>
      current === undefined
        ? current
        : [...guards].reduce<unknown>((data, guard) => guard(data), current),
    );
  });
  return pending;
}

/**
 * Pinta ya el resultado esperado de un cambio y devuelve cómo deshacerlo. Antes cancela la petición en
 * vuelo de esa consulta (su respuesta, anterior al cambio, lo pisaría). Mientras el servidor no
 * contesta, lo que llegue de esa consulta se vuelve a pintar con el cambio. Si la consulta aún no tiene
 * datos no hay nada que adelantar y el cambio no hace nada.
 */
export async function applyOptimistic<T>(
  client: QueryClient,
  { queryKey, update }: OptimisticUpdate<T>,
): Promise<OptimisticChange> {
  const pending = pendingOf(client);
  await client.cancelQueries({ queryKey, exact: true });
  const hash = client.getQueryCache().find({ queryKey, exact: true })?.queryHash;
  const previous = client.getQueryData<T>(queryKey);
  if (hash === undefined || previous === undefined)
    return { rollback: () => {}, release: () => {} };

  const guard: Guard = (data) => update(data as T);
  const guards = pending.get(hash) ?? new Set<Guard>();
  guards.add(guard);
  pending.set(hash, guards);
  client.setQueryData<T>(queryKey, update(previous));

  const release = () => {
    guards.delete(guard);
    if (guards.size === 0 && pending.get(hash) === guards) pending.delete(hash);
  };
  return {
    release,
    rollback: () => {
      release();
      client.setQueryData<T>(queryKey, previous);
      void client.invalidateQueries({ queryKey, exact: true });
    },
  };
}

/** Varios cambios de consultas distintas que se aceptan o se rechazan juntos. */
export const togetherOptimistic = (changes: OptimisticChange[]): OptimisticChange => ({
  release: () => changes.forEach((change) => change.release()),
  rollback: () => changes.forEach((change) => change.rollback()),
});
