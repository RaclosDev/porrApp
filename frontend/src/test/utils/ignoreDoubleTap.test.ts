import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ignoreDoubleTap, installDoubleTapGuard } from '../../utils/ignoreDoubleTap';

let clicks: string[] = [];
let now = 0;

beforeEach(() => {
  installDoubleTapGuard();
  clicks = [];
  // Cada prueba, lejos en el tiempo de los toques de la anterior.
  now += 10_000;
});
afterEach(() => {
  document.body.innerHTML = '';
});

/** Pinta un botón; jsdom no coloca nada, así que lo que hay bajo el dedo se dice con `under`. */
function button(text: string, onClick?: (event: MouseEvent) => void) {
  const element = document.createElement('button');
  element.textContent = text;
  element.addEventListener('click', (event) => {
    clicks.push(text);
    onClick?.(event);
  });
  document.body.append(element);
  return element;
}
const under = (element: Element) => {
  document.elementFromPoint = vi.fn(() => element);
};

/** Un toque `after` ms después del anterior; el teclado y el lector de pantalla mandan `detail` 0. */
function tap(on: Element, { after = 0, x = 100, y = 100, detail = 1 } = {}) {
  now += after;
  for (const type of detail ? ['pointerdown', 'pointerup', 'click'] : ['click']) {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      detail,
    });
    Object.defineProperty(event, 'timeStamp', { value: now });
    on.dispatchEvent(event);
  }
}

/** «Guardar» se va al pulsarlo y en su sitio aparece «Revancha». */
function swap() {
  const next = button('Revancha');
  const save = button('Guardar', () => {
    save.remove();
    under(next);
  });
  under(save);
  tap(save);
  return next;
}

it('el segundo toque no pulsa lo que ha aparecido bajo el dedo, y uno posterior sí', () => {
  const next = swap();
  tap(next, { after: 200 });
  tap(next, { after: 100 });
  expect(clicks).toEqual(['Guardar']);
  tap(next, { after: 300 });
  expect(clicks).toEqual(['Guardar', 'Revancha']);
});

it('un toque lejos, o con el teclado, pasa', () => {
  const next = swap();
  tap(next, { after: 100, x: 140 });
  tap(next, { detail: 0 });
  expect(clicks).toEqual(['Guardar', 'Revancha', 'Revancha']);
});

it('el teclado pasa aunque el toque ignorado acabe en un arrastre', () => {
  const next = swap();
  now += 100;
  const down = new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100 });
  Object.defineProperty(down, 'timeStamp', { value: now });
  next.dispatchEvent(down);
  tap(next, { detail: 0 });
  expect(clicks).toEqual(['Guardar', 'Revancha']);
});

it('el mismo botón, y el de al lado si nada se ha movido, pasan siempre', () => {
  const plus = button('+');
  const minus = button('−');
  under(plus);
  tap(plus);
  tap(plus, { after: 120 });
  tap(minus, { after: 120, x: 125 });
  expect(clicks).toEqual(['+', '+', '−']);
});

it('el mismo botón vuelto a pintar pasa', () => {
  const next = button('+');
  const plus = button('+', () => {
    plus.remove();
    under(next);
  });
  under(plus);
  tap(plus);
  tap(next, { after: 120 });
  expect(clicks).toEqual(['+', '+']);
});

it('una etiqueta y su casilla son el mismo control', () => {
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  label.append('Ana', box);
  document.body.append(label);
  under(box);
  tap(label);
  tap(label, { after: 150 });
  tap(box, { after: 150 });
  expect(box.checked).toBe(true);
});

it('con ignoreDoubleTap tampoco cuenta en el mismo botón, pero dos toques separados sí', () => {
  const rebuy = button('Recompra', ignoreDoubleTap);
  under(rebuy);
  tap(rebuy);
  tap(rebuy, { after: 200 });
  expect(clicks).toHaveLength(1);
  tap(rebuy, { after: 800 });
  expect(clicks).toHaveLength(2);
  tap(rebuy, { detail: 0 });
  tap(rebuy, { detail: 0 });
  expect(clicks).toHaveLength(4);
});
