import { useLayoutEffect, useRef } from 'react';
import { useSettledRef } from './useSettled';

/** Solo se anima con Web Animations y sin movimiento reducido (jsdom y navegadores viejos, no). */
const canAnimate = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)')?.matches &&
  typeof Element.prototype.animate === 'function';

/**
 * Los puestos se intercambian (T10) en vez de saltar: al cambiar General/Jornada, cada escalón se
 * desliza desde donde estaba su gente hasta el nuevo sitio. Se identifica cada escalón por sus
 * personas y se mide con la caja en pantalla, porque el podio se coloca en horizontal.
 */
export function usePodiumSwap<T extends HTMLElement>(trigger: string) {
  const list = useRef<T>(null);
  const boxes = useRef(new Map<string, { x: number; y: number }>());
  // Los escalones que se colocan al llegar los datos no se deslizan.
  const settled = useSettledRef();
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const previous = boxes.current;
    const next = new Map<string, { x: number; y: number }>();
    const animate = previous.size > 0 && settled.current && canAnimate();
    root.querySelectorAll<HTMLElement>('[data-flip-key]').forEach((place) => {
      const key = place.dataset.flipKey ?? '';
      // La animación a medias desplaza la caja: se mide sin ella.
      place.getAnimations?.().forEach((animation) => animation.cancel());
      const box = place.getBoundingClientRect();
      next.set(key, { x: box.left, y: box.top });
      const before = previous.get(key);
      if (!animate || !before) return;
      const dx = before.x - box.left;
      const dy = before.y - box.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      place.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    });
    boxes.current = next;
  }, [trigger, settled]);
  return list;
}
