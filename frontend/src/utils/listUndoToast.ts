import type { ReactNode } from 'react';
import toast from 'react-hot-toast';
import { undoToast } from './undoToast';

let last: string | null = null;

/**
 * Dónde sale el aviso para no tapar una lista que se va tocando seguida: en el móvil, sobre la barra de
 * arriba (56 px); en ancho, en la esquina.
 */
const place = () =>
  window.matchMedia('(max-width: 768px)').matches
    ? ({ position: 'top-center', style: { padding: '3px 12px' } } as const)
    : ({ position: 'bottom-right' } as const);

/** El aviso de deshacer de una lista: uno solo, el de la última marca. */
export function listUndoToast(
  message: ReactNode,
  onUndo: () => unknown,
  id: string,
  undoneMessage?: string,
) {
  // Quitado de golpe: si se fuera poco a poco, se verían dos.
  if (last !== null && last !== id) toast.remove(last);
  last = id;
  undoToast(message, onUndo, { id, undoneMessage, ...place() });
}
