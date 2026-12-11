import { useCallback, useLayoutEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

/**
 * Arrastrar y soltar para reordenar (T11), con el dedo o el ratón desde un asa. Es un atajo: la
 * lista sigue teniendo sus botones ↑/↓, que son la alternativa de un toque (WCAG 2.5.7) y la de
 * teclado. Las filas son los elementos con `data-flip-key` (las mismas de useFlip, que anima el
 * hueco que deja la fila al moverse).
 *
 * `onMove(desde, hasta)` se llama cada vez que la fila cruza la mitad de otra, como las ↑/↓.
 */
export function useDragReorder(onMove: (from: number, to: number) => void) {
  const move = useRef(onMove);
  useLayoutEffect(() => {
    move.current = onMove;
  });

  return useCallback(
    (index: number) => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        const handle = event.currentTarget;
        const row = handle.closest<HTMLElement>('[data-flip-key]');
        const list = row?.parentElement;
        if (!row || !list) return;
        event.preventDefault();
        handle.setPointerCapture?.(event.pointerId);
        let current = index;
        const key = row.dataset.flipKey;
        const dragged = () =>
          list.querySelector<HTMLElement>(`:scope > [data-flip-key="${CSS.escape(key ?? '')}"]`);
        dragged()?.classList.add('is-dragging');
        const onPointerMove = (moveEvent: PointerEvent) => {
          const rows = Array.from(list.querySelectorAll<HTMLElement>(':scope > [data-flip-key]'));
          let target = rows.length - 1;
          for (let position = 0; position < rows.length; position += 1) {
            const box = rows[position]?.getBoundingClientRect();
            if (box && moveEvent.clientY < box.top + box.height / 2) {
              target = position;
              break;
            }
          }
          if (target !== current) {
            move.current(current, target);
            current = target;
          }
        };
        const stop = () => {
          dragged()?.classList.remove('is-dragging');
          handle.removeEventListener('pointermove', onPointerMove);
          handle.removeEventListener('pointerup', stop);
          handle.removeEventListener('pointercancel', stop);
        };
        handle.addEventListener('pointermove', onPointerMove);
        handle.addEventListener('pointerup', stop);
        handle.addEventListener('pointercancel', stop);
      },
    }),
    [],
  );
}
