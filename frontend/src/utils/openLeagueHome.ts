import type { NavigateFunction } from 'react-router-dom';

/**
 * Abre el inicio de otra liga. Primero se sale de la pantalla actual: con la liga nueva, «Mi porra» o
 * «Jornadas» se irían a la suya y pisarían el viaje al inicio.
 */
export async function openLeagueHome(navigate: NavigateFunction, changeLeague: () => void) {
  await navigate('/', { flushSync: true });
  changeLeague();
}
