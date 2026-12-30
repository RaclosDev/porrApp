import { useEffect, useRef } from 'react';

/** Lo que hay que dejar pulsado para que cuente de más en más, y cada cuánto repite. */
const HOLD_MS = 450;

/** Un toque, o dejar pulsado para ir de más en más. */
export function usePress(onTap: () => void, onHold: () => void) {
  const timer = useRef(0);
  const held = useRef(false);
  const repeat = useRef(onHold);
  useEffect(() => {
    repeat.current = onHold;
  });
  useEffect(() => () => window.clearInterval(timer.current), []);
  const release = () => window.clearInterval(timer.current);
  return {
    onPointerDown: () => {
      held.current = false;
      release();
      timer.current = window.setInterval(() => {
        held.current = true;
        repeat.current();
      }, HOLD_MS);
    },
    onPointerUp: release,
    onPointerLeave: release,
    onPointerCancel: release,
    onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
    onClick: () => {
      // Al soltar tras dejar pulsado ya ha contado.
      if (held.current) held.current = false;
      else onTap();
    },
  };
}
