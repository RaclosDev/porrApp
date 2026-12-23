import { expect, it } from 'vitest';
import { invalidText } from '../../utils/invalidNotice';

const control = (html: string) => {
  document.body.innerHTML = html;
  return document.querySelector<HTMLInputElement>('input')!;
};

it('nombra el campo que falta, sin «(opcional)»', () => {
  expect(
    invalidText(control('<label for="a">Entrada <i>(opcional)</i></label><input id="a" required>')),
  ).toBe('Falta «Entrada».');
});

it('en un desplegable usa la etiqueta de su botón', () => {
  expect(
    invalidText(
      control(
        '<button aria-label="Local: Elige equipo"></button><input class="select-menu-validity" required>',
      ),
    ),
  ).toBe('Falta «Local».');
});

it('dice el mínimo y el máximo', () => {
  const field = (value: string) =>
    control(`<input aria-label="Ronda" type="number" min="1" max="6" value="${value}">`);
  expect(invalidText(field('0'))).toBe('«Ronda»: como mínimo 1.');
  expect(invalidText(field('9'))).toBe('«Ronda»: como máximo 6.');
});
