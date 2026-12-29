import type { KeyboardEvent } from 'react';

/** En un `radiogroup`, las flechas pasan de una opción a otra; Espacio o Intro la elige. */
export function moveWithArrows(event: KeyboardEvent<HTMLElement>): HTMLElement | undefined {
  const next = /^Arrow(Right|Down)$/.test(event.key);
  if (!next && !/^Arrow(Left|Up)$/.test(event.key)) return undefined;
  event.preventDefault();
  const options = [
    ...event.currentTarget
      .closest('[role="radiogroup"]')!
      .querySelectorAll<HTMLElement>('[role="radio"]'),
  ];
  const to = options.indexOf(event.currentTarget) + (next ? 1 : -1);
  const target = options[(to + options.length) % options.length];
  target.focus();
  return target;
}

/** Lo mismo donde elegir no manda nada: la opción se marca al llegar a ella, como en un radio nativo. */
export const chooseWithArrows = (event: KeyboardEvent<HTMLElement>) =>
  moveWithArrows(event)?.click();

/** Para el `ref` de lo que aparece en el sitio de lo que se ha pulsado: el foco no se pierde. */
export const focusOnMount = (node: HTMLElement | null) => node?.focus();
