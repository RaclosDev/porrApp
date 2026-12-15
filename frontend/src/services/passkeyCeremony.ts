import { startPasskeyLogin, type PasskeyCeremony } from './api';

/**
 * El reto de acceso con llave que está listo para el próximo intento, compartido por quien lo
 * necesita en la pantalla (el botón de la llave y la apertura automática): si cada uno pidiera el suyo
 * al abrir la pantalla saldrían dos peticiones iguales.
 *
 * Un reto sirve para un solo intento: quien lo toma lo gasta, y el siguiente intento usa otro. Vale
 * 5 minutos en el servidor y aquí se renueva antes.
 */
const FRESH_MS = 4 * 60_000;

let ready: { ceremony: PasskeyCeremony; at: number } | null = null;
let pending: Promise<void> | null = null;
/** Cuántos lo mantienen listo (botones de llave a la vista). */
let holders = 0;
let timer: ReturnType<typeof setInterval> | undefined;
/** Solo para tests: lo que se soltó después de reiniciar no cuenta. */
let generation = 0;

const isFresh = () => ready !== null && Date.now() - ready.at < FRESH_MS;

/** Pide un reto nuevo si no hay uno vigente ni uno de camino. */
function ensure(): void {
  if (pending || isFresh()) return;
  fetchNew();
}

function fetchNew(): void {
  const request = Promise.resolve()
    .then(() => startPasskeyLogin())
    .then((ceremony) => {
      // Nadie lo espera ya (la pantalla se cerró mientras llegaba): no se guarda.
      ready = holders > 0 && ceremony?.requestId ? { ceremony, at: Date.now() } : null;
    })
    .catch(() => {
      ready = null;
    })
    .finally(() => {
      if (pending === request) pending = null;
    });
  pending = request;
}

/** Mantiene un reto listo mientras algo lo necesita a la vista. Devuelve cómo dejar de hacerlo. */
export function holdPasskeyCeremony(): () => void {
  holders++;
  if (holders === 1) timer = setInterval(fetchNew, FRESH_MS);
  ensure();
  const mine = generation;
  let released = false;
  return () => {
    if (released || mine !== generation) return;
    released = true;
    holders--;
    if (holders > 0) return;
    // Sin nadie que lo mantenga, el reto sin usar se descarta y se deja de renovar.
    clearInterval(timer);
    timer = undefined;
    ready = null;
  };
}

/** El reto listo, si sigue vigente; lo gasta y pide otro para el siguiente intento. Sin esperar a la red. */
export function takeReadyPasskeyCeremony(): PasskeyCeremony | undefined {
  const fresh = isFresh() ? ready!.ceremony : undefined;
  ready = null;
  if (holders > 0) ensure();
  return fresh;
}

/**
 * Lo mismo, pero esperando al que ya viene de camino (la apertura automática llega antes que su
 * respuesta). No pide otro hasta que acabe el intento (`replenishPasskeyCeremony`): mientras la llave
 * está abierta, el botón no se puede tocar.
 */
export async function takePendingPasskeyCeremony(): Promise<PasskeyCeremony | undefined> {
  if (pending) await pending;
  const fresh = isFresh() ? ready!.ceremony : undefined;
  ready = null;
  return fresh;
}

/**
 * El reto listo sin gastarlo, para el autocompletado del email: queda pendiente hasta que la persona
 * elige una llave, y si toca el botón antes, ese mismo reto (que no se ha usado) sirve para el toque.
 * Quien lo mire debe llamar a {@link discardPasskeyCeremony} cuando la llave llegue a firmar con él.
 */
export async function peekPasskeyCeremony(): Promise<PasskeyCeremony | undefined> {
  if (pending) await pending;
  return isFresh() ? ready!.ceremony : undefined;
}

/** Ese reto ya no sirve (se firmó con él, aunque fallara después): se quita y se pide otro. */
export function discardPasskeyCeremony(ceremony: PasskeyCeremony): void {
  if (ready?.ceremony !== ceremony) return;
  ready = null;
  if (holders > 0) ensure();
}

/** Tras un intento que no ha cerrado la pantalla, deja un reto listo para el botón. */
export function replenishPasskeyCeremony(): void {
  if (holders > 0) ensure();
}

/** Solo para tests. */
export function resetPasskeyCeremonyForTests(): void {
  clearInterval(timer);
  timer = undefined;
  ready = null;
  pending = null;
  holders = 0;
  generation++;
}
