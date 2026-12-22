import type { UIEvent } from 'react';

/**
 * Tabla completa en el móvil: el nombre se recoge a medida que la desplazas de lado
 * (porra-familia.css). Variable directa en el nodo: no hace falta repintar React.
 */
export const collapseTeamOnScroll = (event: UIEvent<HTMLElement>) =>
  event.currentTarget.style.setProperty(
    '--team-collapse',
    String(Math.min(event.currentTarget.scrollLeft / 128, 1)),
  );
