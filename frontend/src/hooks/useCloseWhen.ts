import { useEffect } from 'react';
import toast from 'react-hot-toast';

/** Cierra lo que estaba abierto sobre algo que ya no está o ha cambiado, y dice por qué. */
export function useCloseWhen(stale: boolean, message: string, close: () => void) {
  useEffect(() => {
    if (!stale) return;
    close();
    toast.error(message, { id: message });
    // `close` cambia en cada render; basta con reaccionar al cambio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale]);
}
