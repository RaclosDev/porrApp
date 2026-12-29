import type { createBrowserRouter } from 'react-router-dom';
import { EMBED } from '../demo/mode';

/**
 * «Atrás» con un diálogo abierto lo cierra en vez de salir de la pantalla: al abrirse apila una
 * entrada de historial con la misma dirección y al cerrarse la quita.
 *
 * Una entrada puede quedarse sin diálogo (se navegó desde dentro, se recargó la página). Al pisarla
 * se pasa de largo, así que nunca hace falta pulsar «Atrás» dos veces.
 *
 * Este módulo tiene que cargarse antes de crear el enrutador: su `popstate` va primero.
 */

type Router = ReturnType<typeof createBrowserRouter>;

interface DialogEntry {
  id: string;
  /** `key` del enrutador en la entrada de debajo, la de la pantalla. */
  key?: string;
  close?: () => void;
  /** Lo que la pantalla ha apuntado en su entrada mientras estaba encima la del diálogo. */
  pageState?: object;
}

interface HistoryState {
  key?: string;
  porrappDialog?: string;
}

const readState = () => window.history.state as HistoryState | null;
const entryId = () => readState()?.porrappDialog;

/** Diálogos abiertos, del más antiguo al más reciente. */
const open: DialogEntry[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export const isDialogOpen = () => open.length > 0;
export function subscribeDialogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** La entrada de diálogo en la que está el historial, tenga o no su diálogo abierto. */
let current: DialogEntry | null = null;
let router: Router | null = null;

/** Hay un `history.back()` nuestro en marcha: hasta que llegue no se toca el historial. */
let rewinding = false;
let waiting: (() => void)[] = [];
/** Por si no hay adónde volver y el navegador no avisa. */
const REWIND_TIMEOUT_MS = 500;
/** Lo que se da a un diálogo para cerrarse antes de volver a ocupar su entrada. */
const CLOSE_GRACE_MS = 100;

function whenSettled(action: () => void) {
  if (rewinding) waiting.push(action);
  else action();
}

function flush() {
  if (rewinding) return;
  const actions = waiting;
  waiting = [];
  // Una de ellas puede volver a mover el historial: las siguientes esperan.
  actions.forEach(whenSettled);
}

function rewind() {
  rewinding = true;
  window.history.back();
  setTimeout(() => {
    if (!rewinding) return;
    rewinding = false;
    flush();
  }, REWIND_TIMEOUT_MS);
}

/** Espera a que el diálogo que se está cerrando quite su entrada. */
function whenOnPage(action: () => void, triesLeft = 25) {
  if (triesLeft > 0 && (current || rewinding)) {
    setTimeout(() => whenOnPage(action, triesLeft - 1), 20);
  } else action();
}

const isOpen = (entry: DialogEntry | null) => entry !== null && open.includes(entry);

/** Sale de la entrada de un diálogo que ya no está abierto. */
function leaveClosedEntry() {
  // El temporizador puede saltar cuando la página ya no existe (los tests, al terminar).
  if (typeof window === 'undefined') return;
  if (rewinding || !current || isOpen(current)) return;
  // Con una navegación en marcha o retenida (LeaveGuard) el historial lo mueve el enrutador.
  if (router) {
    const { navigation, blockers } = router.state;
    if (navigation.state !== 'idle') return;
    if ([...blockers.values()].some((item) => item.state !== 'unblocked')) return;
  }
  rewind();
}

function occupyEntry(entry: DialogEntry) {
  const state = { ...readState(), porrappDialog: entry.id };
  if (current && !isOpen(current)) {
    // La del diálogo que se acaba de cerrar sirve para este.
    entry.key = current.key;
    entry.pageState = current.pageState;
    window.history.replaceState(state, '');
  } else {
    entry.key = readState()?.key;
    window.history.pushState(state, '');
  }
  current = entry;
}

/** Apunta algo en la entrada de la pantalla (la jornada elegida), también desde un menú a medio cerrar. */
export function patchPageState(patch: object): void {
  window.history.replaceState({ ...readState(), ...patch }, '');
  if (current) current.pageState = { ...current.pageState, ...patch };
}

function handlePopState() {
  const left = current;
  const ownMove = rewinding;
  rewinding = false;
  const id = entryId();
  if (left && left.id === id) return;

  // Con el diálogo abierto la pantalla cambió su dirección (`replace`): el cambio pasa a la entrada
  // de debajo, que es la que queda. Va antes que el enrutador, que leerá ya la buena.
  const samePage = left !== null && readState()?.key === left.key;
  const shown = router?.state.location;
  if (samePage && shown && shown.key !== left.key) {
    window.history.replaceState(
      { ...readState(), usr: shown.state as unknown, key: shown.key },
      '',
      shown.pathname + shown.search + shown.hash,
    );
  }

  const pageState = samePage ? left.pageState : undefined;
  if (pageState) window.history.replaceState({ ...readState(), ...pageState }, '');

  current = id ? (open.find((entry) => entry.id === id) ?? { id, key: readState()?.key }) : null;
  if (current && pageState) current.pageState = { ...current.pageState, ...pageState };
  // Después de que el enrutador atienda este mismo evento: si no, anularía lo que navegue el cierre.
  setTimeout(() => {
    if (!ownMove && left && isOpen(left)) {
      left.close?.();
      // Si no se ha cerrado (está guardando, pide confirmación), vuelve a ocupar su entrada.
      setTimeout(() => {
        if (isOpen(left) && current !== left) whenSettled(() => occupyEntry(left));
      }, CLOSE_GRACE_MS);
    }
    leaveClosedEntry();
    flush();
  }, 0);
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', handlePopState);
  // Página recargada con un diálogo abierto: su entrada sigue en el historial.
  const id = entryId();
  if (id) current = { id, key: readState()?.key };
}

/** Apila la entrada del diálogo; devuelve cómo quitarla cuando se cierra. */
export function enterDialog(close: () => void): () => void {
  // La demo del visor de la portada comparte historial con la página que la lleva dentro.
  if (EMBED) return () => {};
  const entry: DialogEntry = { id: Math.random().toString(36).slice(2), close };
  open.push(entry);
  notify();
  whenSettled(() => {
    if (isOpen(entry)) occupyEntry(entry);
  });
  return () => {
    open.splice(open.indexOf(entry), 1);
    notify();
    // Si se ha cerrado para ir a otra pantalla, esa navegación va primero.
    setTimeout(leaveClosedEntry, 0);
  };
}

/** Conecta el enrutador: sus navegaciones esperan a que el historial esté en su sitio. */
export function connectDialogHistory(appRouter: Router): void {
  router = appRouter;
  const navigate = appRouter.navigate.bind(appRouter) as (...args: unknown[]) => Promise<void>;
  appRouter.navigate = ((...args: unknown[]) =>
    new Promise<void>((resolve) => {
      const go = () => resolve(navigate(...args));
      // Volver atrás al cerrar un diálogo es salir de la pantalla: su entrada se quita antes.
      if (typeof args[0] === 'number' && current) whenOnPage(go);
      else whenSettled(go);
    })) as Router['navigate'];
  appRouter.subscribe((state) => {
    if (state.historyAction === 'PUSH' && !entryId()) current = null;
    leaveClosedEntry();
  });
  leaveClosedEntry();
}
