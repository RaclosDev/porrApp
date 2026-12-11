import { useState } from 'react';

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
  if (state.position !== position) {
    const className = position > state.position ? 'slide-from-right' : 'slide-from-left';
    setState({ position, className });
    return className;
  }
  return state.className;
}
