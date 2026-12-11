import { useEffect, useState } from 'react';

/**
 * Verdadero durante 600 ms cuando `key` cambia (no en el primer pintado): el destello de las ciegas
 * al subir de nivel. Los segundos del reloj no pasan por aquí.
 */
export function useLevelFlash(key: string) {
  const [state, setState] = useState({ key, flash: false });
  if (state.key !== key) setState({ key, flash: true });
  useEffect(() => {
    if (!state.flash) return;
    const timer = window.setTimeout(
      () => setState((current) => ({ ...current, flash: false })),
      600,
    );
    return () => window.clearTimeout(timer);
  }, [state.flash, state.key]);
  return state.flash;
}
