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

it('dice qué formato se espera, con el título del campo si lo tiene', () => {
  const logo = (value: string) =>
    control(
      `<input aria-label="Escudo" type="url" pattern="https://.*" title="debe empezar por https://" value="${value}">`,
    );
  expect(invalidText(logo('http://a.es/e.png'))).toBe('«Escudo»: debe empezar por https://.');
  expect(invalidText(logo('escudo'))).toBe('«Escudo»: debe empezar por https://.');
  expect(invalidText(control('<input aria-label="Correo" type="email" value="ana">'))).toBe(
    '«Correo»: escribe un correo completo.',
  );
  expect(invalidText(control('<input aria-label="Web" type="url" value="ana">'))).toBe(
    '«Web»: escribe una dirección web completa.',
  );
  expect(invalidText(control('<input aria-label="Código" pattern="[0-9]*" value="a">'))).toBe(
    '«Código» no tiene el formato correcto.',
  );
});

it('dice la longitud mínima', () => {
  const field = control('<input aria-label="Contraseña" minlength="8" value="abc">');
  // jsdom solo marca `tooShort` si escribe una persona.
  Object.defineProperty(field, 'validity', { value: { tooShort: true } });
  expect(invalidText(field)).toBe('«Contraseña»: como mínimo 8 caracteres.');
});
