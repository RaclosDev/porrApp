import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { unsavedChangesMessage, useUnsavedChangesStore } from '../utils/unsavedChanges';

/** Cada cuánto se busca una versión nueva con la app a la vista; al volver a ella se busca siempre. */
const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
/** Pantalla quieta (el modo TV, por ejemplo): se renueva tras este rato sin que nadie la toque. */
const IDLE_RELOAD_MS = 5 * 60 * 1000;

/** Primera visita: el worker guarda toda la app, y mientras la página carga le quitaría red. */
const FIRST_INSTALL_DELAY_MS = 3000;

const EDITABLE = 'input, textarea, select, [contenteditable="true"]';
const OPEN_DIALOG = '[role="dialog"], [role="alertdialog"], dialog[open], [aria-modal="true"]';

/** Recargar ahora borraría algo: un campo en uso, un diálogo abierto o cambios sin guardar. */
function isBusy(): boolean {
  return (
    Boolean(document.activeElement?.matches(EDITABLE)) ||
    document.querySelector(OPEN_DIALOG) !== null ||
    unsavedChangesMessage(useUnsavedChangesStore.getState()) !== null
  );
}

/**
 * Registra el service worker y pasa a la versión nueva sin interrumpir a nadie.
 *
 * El worker nuevo toma el control en cuanto se instala. En la primera visita no hay nada que
 * renovar, así que no se recarga. En una actualización la recarga espera a un momento en que no se
 * pierda nada: al cambiar de pantalla, al dejar la app en segundo plano o tras un rato sin tocarla.
 * Si antes hace falta un trozo que ya no existe, de eso se ocupa `services/chunkReload.ts`.
 */
export default function PwaUpdater() {
  const { pathname } = useLocation();
  const reloadWhenIdle = useRef<() => void>(() => {});
  const typed = useRef(false);

  useEffect(() => {
    const workers = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    if (!workers) return undefined;

    let updateReady = false;
    let reloading = false;
    let controlled = Boolean(workers.controller);
    let lastTouch = Date.now();

    const reloadIfSafe = () => {
      if (!updateReady || reloading || typed.current || isBusy()) return;
      reloading = true;
      window.location.reload();
    };
    reloadWhenIdle.current = reloadIfSafe;

    const onControllerChange = () => {
      // Primera instalación: la página ya es la versión que acaba de guardar el worker.
      if (!controlled) {
        controlled = true;
        return;
      }
      updateReady = true;
      if (document.visibilityState === 'hidden') reloadIfSafe();
    };
    const checkForUpdate = () => {
      if (!navigator.onLine) return;
      workers
        .getRegistration()
        .then((registration) => registration?.update())
        .catch(() => {
          // Sin red o a medio desplegar: se vuelve a mirar en la próxima ocasión.
        });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
      else reloadIfSafe();
    };
    const onTouch = () => {
      lastTouch = Date.now();
    };
    const onInput = () => {
      typed.current = true;
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastTouch >= IDLE_RELOAD_MS) reloadIfSafe();
      checkForUpdate();
    }, UPDATE_CHECK_INTERVAL_MS);

    workers.addEventListener('controllerchange', onControllerChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('input', onInput, true);
    window.addEventListener('pageshow', checkForUpdate);
    for (const event of ['pointerdown', 'keydown', 'scroll'])
      window.addEventListener(event, onTouch, { capture: true, passive: true });

    let installTimer: number | undefined;
    const register = () => {
      workers.register('/sw.js', { scope: '/' }).catch((error: unknown) => {
        console.error('No se pudo registrar el Service Worker de PorrApp:', error);
      });
    };
    const registerLater = () => {
      installTimer = window.setTimeout(register, FIRST_INSTALL_DELAY_MS);
    };
    if (controlled) register();
    else if (document.readyState === 'complete') registerLater();
    else window.addEventListener('load', registerLater, { once: true });

    return () => {
      reloadWhenIdle.current = () => {};
      window.clearInterval(timer);
      window.clearTimeout(installTimer);
      window.removeEventListener('load', registerLater);
      workers.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('input', onInput, true);
      window.removeEventListener('pageshow', checkForUpdate);
      for (const event of ['pointerdown', 'keydown', 'scroll'])
        window.removeEventListener(event, onTouch, { capture: true });
    };
  }, []);

  // Pantalla nueva: lo escrito en la anterior ya se envió o se dejó.
  useEffect(() => {
    typed.current = false;
    reloadWhenIdle.current();
  }, [pathname]);

  return null;
}
