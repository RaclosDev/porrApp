import { useEffect, useState } from 'react';

/** Un guardado normal tarda menos: antes de esto no se avisa, para que el texto no parpadee. */
const SLOW_MS = 1000;

/** Lo pendiente lleva ya un rato sin confirmarse. Cada vez que cambia `progress` se vuelve a contar. */
export function useSlow(waiting: boolean, progress = 0): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [waiting, progress]);
  return slow;
}
