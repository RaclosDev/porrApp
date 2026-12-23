import { useEffect, useRef, type RefObject } from 'react';

/**
 * Un botón que se cambia por su confirmación (y al revés) se lleva el foco al desaparecer. Al abrirse
 * pasa a `opened` y al cerrarse vuelve a `closed`, solo si se había perdido.
 */
export function useSwapFocus(
  open: boolean,
  opened: RefObject<HTMLElement | null>,
  closed: RefObject<HTMLElement | null>,
) {
  const was = useRef(open);
  useEffect(() => {
    if (was.current === open) return;
    was.current = open;
    if (document.activeElement === document.body) (open ? opened : closed).current?.focus();
  }, [open, opened, closed]);
}
