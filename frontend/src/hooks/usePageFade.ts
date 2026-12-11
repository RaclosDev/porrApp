import { useEffect, useRef } from 'react';

const canAnimate = () =>
  typeof window.matchMedia === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)')?.matches &&
  typeof Element.prototype.animate === 'function';

/**
 * Cambio de pantalla (O3): al pasar a otra ruta, el contenido entra con un fundido corto y sube
 * unos píxeles, en vez de sustituirse de golpe. No vuelve a montar la página: solo anima el
 * contenedor, así que el estado de cada pantalla no se pierde.
 */
export function usePageFade<T extends HTMLElement>(routeKey: string) {
  const ref = useRef<T>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const element = ref.current;
    if (!element || !canAnimate()) return;
    element.animate(
      [
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [routeKey]);
  return ref;
}
