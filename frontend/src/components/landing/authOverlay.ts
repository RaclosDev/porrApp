import { useLocation, type Location } from 'react-router-dom';

/**
 * Acceso por encima de la página: los enlaces de «Iniciar sesión» y «Crear mi liga» de las páginas
 * públicas llevan a /login o /registro con la página de la que salen en `state.background`. Así la
 * dirección cambia (se puede compartir, atrás lo cierra) pero la página de debajo sigue montada y el
 * muro no vuelve a empezar. Quien entra directamente en /login ve la página de acceso sola.
 */
const AUTH_PATHS = new Set(['/login', '/registro']);

interface OverlayState {
  background?: Location;
}

/** La página que queda debajo del acceso, si el acceso se ha abierto encima de una. */
export function authBackground(location: Location): Location | undefined {
  if (!AUTH_PATHS.has(location.pathname)) return undefined;
  const background = (location.state as OverlayState | null)?.background;
  return background && !AUTH_PATHS.has(background.pathname) ? background : undefined;
}

/** La ubicación de la página que se ve: la de debajo del acceso abierto encima, o la actual. */
export function usePageLocation(): Location {
  const location = useLocation();
  return authBackground(location) ?? location;
}

/** Estado para un enlace al acceso: abre encima de la página actual (o mantiene la de debajo). */
export function useAuthLinkState(): OverlayState {
  const location = useLocation();
  return { background: authBackground(location) ?? location };
}
