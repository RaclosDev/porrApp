import { useEffect, useEffectEvent, type Dispatch, type SetStateAction } from 'react';

/** Algo tocado mientras se esperaba ya no se puede elegir: se cerró o cambió desde otro dispositivo. */
export const HELD_LOST_TEXT = 'Un cambio no se pudo aplicar. Revisa tu predicción.';

/**
 * Lo que se toca mientras un envío sigue en camino y aún no se ha leído lo guardado. Aplicarlo ya pisaría lo demás:
 * espera y se aplica después, en orden y de uno en uno, sobre lo que haya entonces. La lista vive en quien monta el
 * editor, que se abre otra vez al volver la red.
 */
export function useHeldTaps<T>(
  held: T[],
  setHeld: Dispatch<SetStateAction<T[]>>,
  ready: boolean,
  apply: (tap: T) => void,
): (tap: T) => void {
  const applyNext = useEffectEvent(apply);
  useEffect(() => {
    if (!ready || held.length === 0) return;
    const [tap] = held;
    applyNext(tap);
    setHeld((current) => current.filter((item) => item !== tap));
  }, [ready, held, setHeld]);
  return (tap) => {
    if (ready && held.length === 0) apply(tap);
    else setHeld((current) => [...current, tap]);
  };
}
