import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';

interface DialogBackdropProps {
  id?: string;
  /** Clase del fondo (`paper-dialog-overlay`, `league-admin-overlay`…). */
  className: string;
  /** Se llama al pulsar el fondo, fuera del panel. */
  onDismiss: (event: MouseEvent) => void;
  /** El panel, que lleva `role="dialog"`, `aria-modal` y el foco (useDialogFocus). */
  children: ReactNode;
}

const EXIT_MS = 160;

const canAnimate = () =>
  typeof window.matchMedia === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)')?.matches &&
  typeof Element.prototype.animate === 'function';

/**
 * Salida del diálogo (O10). Quien lo abre lo quita del árbol de golpe; para que no desaparezca
 * en seco, al desmontarse se deja en su sitio una copia inerte (sin foco, sin clics, oculta a los
 * lectores de pantalla) que se desvanece y se borra. Así sirve para todos los diálogos sin que
 * cada uno tenga que esperar a una animación antes de cerrarse.
 */
function leaveGhost(node: HTMLElement) {
  const ghost = node.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  ghost.style.pointerEvents = 'none';
  ghost.style.animation = 'none';
  ghost.querySelectorAll<HTMLElement>('[id]').forEach((child) => child.removeAttribute('id'));
  document.body.appendChild(ghost);
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: EXIT_MS,
    easing: 'cubic-bezier(0.4, 0, 1, 1)',
    fill: 'forwards',
  });
  const panel = ghost.firstElementChild as HTMLElement | null;
  panel?.animate([{ transform: 'none' }, { transform: 'translateY(6px) scale(0.98)' }], {
    duration: EXIT_MS,
    easing: 'cubic-bezier(0.4, 0, 1, 1)',
    fill: 'forwards',
    composite: 'add',
  });
  const remove = () => ghost.remove();
  fade.onfinish = remove;
  window.setTimeout(remove, EXIT_MS + 100);
}

/**
 * Fondo de un diálogo modal. Pulsar fuera del panel lo cierra; es un atajo de ratón, con teclado
 * se cierra con Escape (useDialogFocus). El fondo es presentación: el diálogo es el panel.
 */
export default function DialogBackdrop({
  id,
  className,
  onDismiss,
  children,
}: DialogBackdropProps) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    const openedAt = performance.now();
    return () => {
      // En desarrollo React monta y desmonta dos veces al abrir: eso no es un cierre.
      if (!node || performance.now() - openedAt < 80 || !canAnimate()) return;
      leaveGhost(node);
    };
  }, []);
  return (
    <div
      ref={ref}
      id={id}
      className={className}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss(event);
      }}
    >
      {children}
    </div>
  );
}
