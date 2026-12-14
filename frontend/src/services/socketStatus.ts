import { useSyncExternalStore } from 'react';

/**
 * Si el WebSocket de la app está abierto. Las pantallas en directo lo miran para decidir cada
 * cuánto vuelven a pedir sus datos por su cuenta: con el canal abierto los avisos llegan solos.
 */
let connected = false;
const listeners = new Set<() => void>();

export function setSocketConnected(value: boolean) {
  if (connected === value) return;
  connected = value;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Red de seguridad con el canal abierto: por si se pierde un aviso o el canal se queda mudo. */
export const LIVE_SAFETY_POLL_MS = 60_000;
/** Sin canal (red que lo corta, servidor reiniciando) se vuelve al sondeo para no dejar la mesa parada. */
export const LIVE_OFFLINE_POLL_MS = 10_000;

/** Cada cuánto recarga por su cuenta una pantalla en directo que ya recibe avisos por el WebSocket. */
export function useLivePollInterval() {
  const open = useSyncExternalStore(
    subscribe,
    () => connected,
    () => false,
  );
  return open ? LIVE_SAFETY_POLL_MS : LIVE_OFFLINE_POLL_MS;
}
