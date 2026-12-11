import { useLayoutEffect, useRef } from 'react';

const canAnimate = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)')?.matches &&
  typeof Element !== 'undefined' &&
  typeof Element.prototype.animate === 'function';

/** Tiempo tras la primera medida en el que los cambios son de la carga, no del usuario. */
const SETTLE_MS = 800;

/** Desplazamiento vertical que se ve ahora mismo por una animación a medias. */
function currentShift(element: HTMLElement) {
  const transform = getComputedStyle(element).transform;
  if (!transform || transform === 'none') return 0;
  return new DOMMatrixReadOnly(transform).m42;
}

/**
 * Ordenación animada (T10, técnica FLIP). Las filas con `data-flip-key` dentro del contenedor se
 * deslizan desde donde estaban hasta su nuevo sitio cuando cambia `trigger` (el orden, el filtro,
 * la jornada), en vez de saltar. Si se reordena a mitad de un deslizamiento, sigue desde donde se
 * ve la fila: se puede interrumpir.
 */
export function useFlip<T extends HTMLElement>(trigger: unknown) {
  const container = useRef<T>(null);
  const positions = useRef(new Map<string, number>());
  // Las filas que se recolocan mientras llegan los datos al entrar no se animan.
  const firstMeasure = useRef<number | null>(null);

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const rows = root.querySelectorAll<HTMLElement>('[data-flip-key]');
    const previous = positions.current;
    const next = new Map<string, number>();
    firstMeasure.current ??= performance.now();
    const settled = performance.now() - firstMeasure.current > SETTLE_MS;
    const animate = previous.size > 0 && settled && canAnimate();
    rows.forEach((row) => {
      const key = row.dataset.flipKey ?? '';
      const top = row.offsetTop;
      next.set(key, top);
      if (!animate) return;
      const before = previous.get(key);
      if (before === undefined) return;
      const shift = currentShift(row);
      row.getAnimations().forEach((animation) => animation.cancel());
      const delta = before + shift - top;
      if (Math.abs(delta) < 1) return;
      row.animate([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], {
        duration: 320,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    });
    positions.current = next;
  }, [trigger]);

  return container;
}
