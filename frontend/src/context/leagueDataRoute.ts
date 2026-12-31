import { useSyncExternalStore } from 'react';

/**
 * Pantallas que no enseñan nada de los partidos ni del ranking de la liga activa: legales, crear una
 * liga, una partida o un torneo, la vista pública de una partida, la entrada de LinkedIn y el panel de
 * administración. Su cabecera y su navegación solo usan la lista de ligas y la clase de la liga activa.
 */
const WITHOUT_LEAGUE_DATA = new Set([
  '/privacidad',
  '/aviso-legal',
  '/crear-liga',
  '/marcador/nuevo',
  '/poker/nueva',
  '/torneos/nuevo',
  '/linkedin',
  '/activar-avisos',
  '/tester-android',
  '/gestion-7k2q',
]);

/** ¿La pantalla de esta dirección usa los partidos y el ranking de la liga activa? */
export function routeUsesLeagueData(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return !WITHOUT_LEAGUE_DATA.has(path) && !/^\/(?:ver|resumen)\//.test(path);
}

/** Pantallas de la liga que no enseñan los partidos de la competición: pedirlos es bajar la temporada entera. */
const WITHOUT_MATCHES = new Set(['/ranking', '/jornadas', '/tabla', '/mis-ligas']);

/** ¿Conviene pedir los partidos de la competición antes de que lo haga la pantalla? */
export function routeUsesMatches(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return routeUsesLeagueData(path) && !WITHOUT_MATCHES.has(path);
}

// La dirección actual la mantiene el enrutador (`trackRoutePath`); al arrancar es la del navegador.
let currentPath = typeof window === 'undefined' ? '/' : window.location.pathname;
const listeners = new Set<() => void>();

/** El enrutador avisa aquí de cada cambio de dirección, antes de que React pinte la pantalla nueva. */
export function trackRoutePath(pathname: string): void {
  if (pathname === currentPath) return;
  currentPath = pathname;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * Si hay que pedir los partidos y el ranking de la liga activa. Quien monta las consultas (el contexto
 * de la app) lo lee aquí en vez de pedirlos en todas las pantallas; lo ya guardado en caché se sigue
 * enseñando.
 */
export function useLeagueDataWanted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => routeUsesLeagueData(currentPath),
    () => true,
  );
}

/** Lo mismo para los partidos de la competición, que solo usan algunas pantallas de la liga. */
export function useMatchesWanted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => routeUsesMatches(currentPath),
    () => true,
  );
}
