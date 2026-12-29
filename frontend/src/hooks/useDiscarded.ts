import { useEffect, useRef } from 'react';

/**
 * Pasa a `true` cuando el formulario se cierra. Un guardado con una comprobación previa en camino lo mira
 * antes de enviar: lo que ya se ha descartado no se envía.
 */
export function useDiscarded() {
  const discarded = useRef(false);
  useEffect(() => {
    discarded.current = false;
    return () => {
      discarded.current = true;
    };
  }, []);
  return discarded;
}
