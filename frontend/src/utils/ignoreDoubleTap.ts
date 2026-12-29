/** Lo que puede tardar el segundo toque de uno doble y lo que se puede mover el dedo entre los dos. */
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 30;

const EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const;

/** Quita el oyente del toque anterior, si aún está. */
let stopIgnoring = () => {};

/**
 * Tras un toque que cierra una ventana, ignora el segundo si es uno doble (enseguida y en el mismo sitio):
 * caería en lo que había detrás. Un toque en otro sitio, o más tarde, pasa como siempre.
 */
export function ignoreDoubleTap(
  tap: Pick<MouseEvent, 'clientX' | 'clientY' | 'detail' | 'timeStamp'>,
) {
  // Con el teclado no hay segundo toque que caiga detrás.
  if (tap.detail === 0) return;
  stopIgnoring();
  // Con la hora del toque y no la de atenderlo: con la app ocupada, los dos llegan con retraso.
  const until = tap.timeStamp + DOUBLE_TAP_MS;
  let ignoring = false;
  const onEvent = (event: MouseEvent) => {
    if (event.type === 'pointerdown') {
      const near = Math.hypot(event.clientX - tap.clientX, event.clientY - tap.clientY);
      ignoring = event.timeStamp < until && near <= DOUBLE_TAP_PX;
      if (!ignoring) return stopIgnoring();
    }
    if (!ignoring) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'click') stopIgnoring();
  };
  EVENTS.forEach((type) => window.addEventListener(type, onEvent, true));
  stopIgnoring = () => {
    EVENTS.forEach((type) => window.removeEventListener(type, onEvent, true));
    stopIgnoring = () => {};
  };
}
