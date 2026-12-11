import { useEffect, useState } from 'react';
import { useSettled } from '../../hooks/useSettled';

/**
 * Verdadero durante 600 ms cuando `key` cambia (no en el primer pintado): el destello de las ciegas
 * al subir de nivel. Los segundos del reloj no pasan por aquí.
 */
export function useLevelFlash(key: string) {
  const [state, setState] = useState({ key, flash: false });
  // El nivel que llega con los datos al entrar en la mesa no destella.
  const settled = useSettled();
  if (state.key !== key) setState({ key, flash: settled });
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
