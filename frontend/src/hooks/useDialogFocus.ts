import { useEffect, useRef, type RefObject } from 'react';
import { isAndroidApp } from '../services/androidApp';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

interface DialogFocusOptions {
  /** Si el diálogo está abierto. Por defecto, mientras el componente está montado. */
  active?: boolean;
  /** Se llama al pulsar Escape. Sin él, Escape no hace nada desde este hook. */
  onEscape?: () => void;
  /** Zona donde se atrapa el foco; por defecto, el propio contenedor (p. ej. una confirmación anidada). */
  getScope?: () => HTMLElement | null | undefined;
}

/** Diálogos abiertos, del más antiguo al más reciente: solo el último atiende el teclado. */
const openDialogs: symbol[] = [];

/**
 * Gestión de foco de un diálogo modal: lo enfoca al abrir, atrapa el foco con Tab,
 * cierra con Escape y devuelve el foco al elemento que lo abrió al cerrarse.
 * El contenedor debe poder recibir foco (`tabIndex={-1}`).
 */
export function useDialogFocus(
  containerRef: RefObject<HTMLElement | null>,
  { active = true, onEscape, getScope }: DialogFocusOptions = {},
) {
  // Siempre la última versión de los callbacks, sin volver a registrar el listener.
  const optionsRef = useRef({ onEscape, getScope });
  useEffect(() => {
    optionsRef.current = { onEscape, getScope };
  });

  useEffect(() => {
    if (!active) return;
    const id = Symbol('dialog');
    openDialogs.push(id);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    containerRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== id) return;

      if (event.key === 'Escape') {
        const { onEscape: escape } = optionsRef.current;
        if (escape) {
          event.preventDefault();
          escape();
        }
        return;
      }

      if (event.key !== 'Tab') return;
      const scope = optionsRef.current.getScope?.() ?? containerRef.current;
      if (!scope) return;
      const focusables = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.offsetParent !== null || element === document.activeElement,
      );
      if (focusables.length === 0) {
        event.preventDefault();
        scope.focus?.();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeEl = document.activeElement;
      const outsideScope = !scope.contains(activeEl);
      if (event.shiftKey && (activeEl === first || activeEl === scope || outsideScope)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (activeEl === last || outsideScope)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const index = openDialogs.indexOf(id);
      if (index !== -1) openDialogs.splice(index, 1);
      if (opener?.isConnected) opener.focus();
    };
  }, [active, containerRef]);

  // En la app de Google Play, el botón «atrás» del móvil cierra el diálogo en vez de salir de la
  // pantalla, como en cualquier app. Se apila una entrada de historial con la misma dirección.
  const closesOnBack = Boolean(onEscape);
  useEffect(() => {
    if (!active || !closesOnBack || !isAndroidApp()) return;
    const id = Math.random().toString(36).slice(2);
    // Conserva el estado del router (idx, key) para que no pierda la cuenta del historial.
    const routerState: unknown = window.history.state;
    const marker = { ...(routerState as object | null), porrappDialog: id };
    const ours = () =>
      (window.history.state as { porrappDialog?: string } | null)?.porrappDialog === id;
    let closed = false;
    window.history.pushState(marker, '');

    const handlePopState = () => {
      if (closed || ours()) return;
      // Solo el diálogo de arriba: es el que tenía la entrada actual.
      if (backStack[backStack.length - 1] !== marker) return;
      optionsRef.current.onEscape?.();
      // Si no se ha cerrado (p. ej. está guardando), vuelve a ocupar la entrada.
      setTimeout(() => {
        if (!closed) window.history.pushState(marker, '');
      }, 0);
    };

    backStack.push(marker);
    window.addEventListener('popstate', handlePopState);
    return () => {
      closed = true;
      window.removeEventListener('popstate', handlePopState);
      const index = backStack.indexOf(marker);
      if (index !== -1) backStack.splice(index, 1);
      // Cerrado desde la propia pantalla: se quita la entrada. Si se ha navegado, ya no es la actual.
      if (ours()) window.history.back();
    };
  }, [active, closesOnBack]);
}

/** Entradas de historial de los diálogos abiertos en la app, de la más antigua a la más reciente. */
const backStack: object[] = [];
