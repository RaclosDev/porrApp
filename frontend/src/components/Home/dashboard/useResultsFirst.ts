import { useState } from 'react';
import { flushSync } from 'react-dom';

/** Aplica un cambio deslizando las tarjetas a su nuevo sitio en vez de que salten. */
function slideCards(apply: () => void) {
  if (
    typeof document.startViewTransition !== 'function' ||
    document.visibilityState !== 'visible' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    apply();
    return;
  }
  // Los menús solo llevan nombre de transición mientras dura: puesto siempre, la barra fija
  // del iPhone se descolocaba al hacer scroll.
  const root = document.documentElement;
  root.classList.add('is-reordering');
  const done = () => root.classList.remove('is-reordering');
  document.startViewTransition(() => flushSync(apply)).finished.then(done, done);
}

/**
 * Si se ha subido arriba el otro bloque de la jornada, y cómo cambiarlo. Se guarda por liga: al
 * cambiar de liga se vuelve al orden de entrada.
 */
export function useResultsFirst(groupId: string) {
  const [flippedGroup, setFlippedGroup] = useState<string | null>(null);
  const flipped = flippedGroup === groupId;
  const toggle = () => slideCards(() => setFlippedGroup(flipped ? null : groupId));
  return [flipped, toggle] as const;
}
