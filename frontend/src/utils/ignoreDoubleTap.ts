/** Lo que puede tardar el segundo toque de uno doble y lo que se puede mover el dedo entre los dos. */
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 30;

const EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const;
const CONTROLS =
  'a,button,input,select,textarea,summary,label,[role=button],[role=option],[role=radio],[role=tab]';

interface Tap {
  /** El control tocado; fuera de uno (el fondo de una ventana), lo que hubiera. */
  on: Element;
  x: number;
  y: number;
  /** La hora del toque y no la de atenderlo: con la app ocupada, los dos llegan con retraso. */
  time: number;
  /** Tampoco cuenta el segundo en el mismo botón. */
  once: boolean;
}

type TapEvent = Pick<MouseEvent, 'clientX' | 'clientY' | 'detail' | 'timeStamp' | 'target'>;

let pressed: Element | null = null;
let last: Tap | null = null;
let ignoring = false;

/** El control de un punto; una etiqueta y su casilla son el mismo. */
function controlAt(element: Element): Element {
  const control = element.closest(CONTROLS);
  return (control instanceof HTMLLabelElement && control.control) || control || element;
}

/** Lo tocado sigue en ese punto: nada se ha movido y un toque al lado es a propósito. */
function stillThere({ on, x, y }: Tap) {
  const top = document.elementFromPoint(x, y);
  if (!top) return true;
  const now = controlAt(top);
  if (now === on) return true;
  // El mismo control, vuelto a pintar en su sitio.
  if (!on.isConnected) {
    return (
      now.tagName === on.tagName &&
      now.textContent === on.textContent &&
      now.getAttribute('aria-label') === on.getAttribute('aria-label')
    );
  }
  // Un control apagado puede dejar pasar el toque a lo que lo contiene.
  const box = on.getBoundingClientRect();
  return top.contains(on) && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

function isStray(event: MouseEvent) {
  if (!last || event.timeStamp - last.time >= DOUBLE_TAP_MS) return false;
  if (Math.hypot(event.clientX - last.x, event.clientY - last.y) > DOUBLE_TAP_PX) return false;
  return last.once || (controlAt(event.target as Element) !== last.on && !stillThere(last));
}

const tapOf = (event: TapEvent, on: Element, once: boolean): Tap => ({
  on,
  x: event.clientX,
  y: event.clientY,
  time: event.timeStamp,
  once,
});

function onEvent(event: MouseEvent) {
  const click = event.type === 'click';
  // El teclado, el lector de pantalla y los clics por código (`detail` 0) pasan siempre.
  if (click && event.detail === 0) return;
  if (event.type === 'pointerdown') {
    ignoring = isStray(event);
    pressed = event.target as Element;
  }
  if (ignoring) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (click) ignoring = false;
  } else if (click && pressed) {
    last = tapOf(event, controlAt(pressed), false);
    pressed = null;
  }
}

/**
 * En toda la app: si un toque cambia lo que hay bajo el dedo (abre o cierra una ventana, pasa de paso,
 * quita una fila), el segundo de uno doble no pulsa lo que ha aparecido. El mismo botón dos veces, o el
 * de al lado sin que nada se mueva, pasan siempre.
 */
export function installDoubleTapGuard() {
  EVENTS.forEach((type) => window.addEventListener(type, onEvent, true));
}

/**
 * Para un botón que al repetirse hace otra cosa (apuntar otra ronda, saltar otro nivel, el paso
 * siguiente): tampoco cuenta el segundo toque de uno doble en él. Dos toques separados cuentan los dos.
 */
export function ignoreDoubleTap(event: TapEvent) {
  if (event.detail === 0) return;
  // Repetirlo no lo duplica: es el mismo oyente.
  installDoubleTapGuard();
  last = tapOf(event, controlAt(event.target as Element), true);
}
