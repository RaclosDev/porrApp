import { useEffect, useRef } from 'react';
import { enterDialog } from '../services/dialogHistory';

/** Mientras `active`, el botón o el gesto «Atrás» llama a `onClose` en vez de salir de la pantalla. */
export function useBackToClose(onClose: (() => void) | undefined, active = true) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const enabled = active && Boolean(onClose);
  useEffect(() => {
    if (!enabled) return undefined;
    return enterDialog(() => onCloseRef.current?.());
  }, [enabled]);
}
