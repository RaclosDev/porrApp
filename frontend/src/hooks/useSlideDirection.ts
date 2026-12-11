import { useState } from 'react';
import { useSettled } from './useSettled';

/**
 * Dirección del deslizamiento (T09): al avanzar (jornada, ronda o paso siguiente) el contenido
 * entra por la derecha y al retroceder por la izquierda. Devuelve la clase de motion.css; quien la
 * usa pone `key={position}` en el bloque para que la entrada se repita en cada cambio.
 */
export function useSlideDirection(position: number) {
  const [state, setState] = useState<{ position: number; className: string }>({
    position,
    className: '',
  });
  // Al entrar, la posición se ajusta cuando llegan los datos (la jornada actual): eso no es
  // navegar y no se desliza.
  const settled = useSettled();
  if (state.position !== position) {
    const direction = position > state.position ? 'slide-from-right' : 'slide-from-left';
    const className = settled ? direction : '';
    setState({ position, className });
    return className;
  }
  return state.className;
}
