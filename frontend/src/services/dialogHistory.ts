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
  /** Cuántas entradas de diálogo lleva apiladas: dice si se ha ido hacia atrás o hacia adelante. */
  depth?: number;
}

interface HistoryState {
  key?: string;
  porrappDialog?: string;
  porrappDepth?: number;
  /** `pageState`, también aquí: al recargar con el diálogo abierto, la entrada de la pantalla aún no lo tiene. */
  porrappPage?: object;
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

/** La entrada actual, cuando su diálogo no está abierto (se recargó o se ha vuelto a ella). */
function strayEntry(id: string): DialogEntry {
  const state = readState();
  return { id, key: state?.key, depth: state?.porrappDepth, pageState: state?.porrappPage };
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
  if (current && !isOpen(current)) {
    // La del diálogo que se acaba de cerrar sirve para este.
    entry.key = current.key;
    entry.pageState = current.pageState;
    entry.depth = current.depth;
    window.history.replaceState({ ...readState(), porrappDialog: entry.id }, '');
  } else {
    const state = readState();
    entry.key = state?.key;
    entry.depth = (state?.porrappDepth ?? 0) + 1;
    window.history.pushState({ ...state, porrappDialog: entry.id, porrappDepth: entry.depth }, '');
  }
  current = entry;
}

/** Apunta algo en la entrada de la pantalla (la jornada elegida), también desde un menú a medio cerrar. */
export function patchPageState(patch: object): void {
  if (current) current.pageState = { ...current.pageState, ...patch };
  window.history.replaceState(
    { ...readState(), ...patch, ...(current && { porrappPage: current.pageState }) },
    '',
  );
}

/** Una página recién abierta no lleva clave en su entrada: para el enrutador es «default». */
const sameKey = (a = 'default', b = 'default') => a === b;

function handlePopState() {
  const left = current;
  const ownMove = rewinding;
  rewinding = false;
  const id = entryId();
  if (left && left.id === id) return;

  // Con el diálogo abierto la pantalla cambió su dirección (`replace`): el cambio pasa a la entrada
  // de debajo, que es la que queda. Va antes que el enrutador, que leerá ya la buena.
  const samePage = left !== null && sameKey(readState()?.key, left.key);
  const shown = router?.state.location;
  if (samePage && shown && shown.key !== left.key) {
    window.history.replaceState(
      { ...readState(), usr: shown.state as unknown, key: shown.key },
      '',
      shown.pathname + shown.search + shown.hash,
    );
  }

  const pageState = samePage ? left.pageState : undefined;
  current = id ? (open.find((entry) => entry.id === id) ?? strayEntry(id)) : null;
  // Con otra entrada de diálogo debajo, el cambio de dirección aún tiene que llegar a la de la pantalla.
  if (current && samePage) current.key = left.key;
  if (pageState) patchPageState(pageState);
  // «Adelante» hasta la entrada de un menú ya cerrado: solo hay que retroceder.
  const forward = id !== undefined && left !== null && (current?.depth ?? 0) > (left.depth ?? 0);
  // Después de que el enrutador atienda este mismo evento: si no, anularía lo que navegue el cierre.
  setTimeout(() => {
    if (!ownMove && !forward && left && isOpen(left)) {
      // El de más arriba: quien preguntó antes de cerrarse volvió a ocupar una entrada, y la suya quedó
      // por encima de la de su pregunta.
      open.at(-1)?.close?.();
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
  if (id) current = strayEntry(id);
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
