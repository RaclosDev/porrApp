import type { ReactNode } from 'react';
import toast, { type ToastOptions } from 'react-hot-toast';
import { errorMessage } from './errors';

interface UndoToastOptions extends Pick<ToastOptions, 'position' | 'style'> {
  /** Cuánto tiempo se puede deshacer. Ocho segundos dan para leerlo y reaccionar. */
  duration?: number;
  /** Aviso cuando se ha deshecho bien; sin él, el aviso solo se cierra. */
  undoneMessage?: string;
  /** Para poder quitar el aviso si se deshace por otro lado. */
  id?: string;
}

const shownIds = new Set<string>();

/** Quita los avisos de deshacer: en el móvil tapan los botones de abajo de una ventana. */
export function dismissUndoToasts() {
  shownIds.forEach((id) => toast.dismiss(id));
  shownIds.clear();
}

/**
 * Deshacer en vez de confirmar (T13): la acción se hace al momento y un aviso deja deshacerla
 * durante unos segundos, con una barra que enseña cuánto queda. Solo para acciones que se pueden
 * revertir de verdad; lo irreversible sigue pidiendo confirmación.
 */
export function undoToast(
  message: ReactNode,
  onUndo: () => unknown,
  { duration = 8000, undoneMessage, ...options }: UndoToastOptions = {},
) {
  const undo = async (id: string) => {
    toast.dismiss(id);
    try {
      await onUndo();
      if (undoneMessage) toast.success(undoneMessage);
    } catch (reason) {
      toast.error(errorMessage(reason, 'No se pudo deshacer'));
    }
  };
  const shownId = toast.success(
    (shown) => (
      <span className="undo-toast">
        <span>{message}</span>
        <button type="button" onClick={() => void undo(shown.id)}>
          Deshacer
        </button>
        <i
          className="undo-toast-timer"
          aria-hidden="true"
          style={{ animationDuration: `${duration}ms` }}
        />
      </span>
    ),
    { duration, ...options },
  );
  shownIds.add(shownId);
  return shownId;
}
