/** Competiciones con fase de liga antes de las eliminatorias: su tabla decide quién juega cada ronda. */
const LEAGUE_PHASE = new Set(['uefa.champions', 'uefa.europa', 'uefa.europa.conf']);

export const hasLeaguePhase = (externalId: string | null | undefined) =>
  LEAGUE_PHASE.has(externalId ?? '');

/** Qué decir mientras unas eliminatorias sorteadas ronda a ronda aún no tienen cruces. */
export function knockoutDrawPendingText(externalId: string | null | undefined): string {
  if (hasLeaguePhase(externalId)) {
    return 'Los cruces se sortean al acabar la fase de liga.';
  }
  if (externalId === 'esp.copa_del_rey') {
    return 'Se predice desde dieciseisavos, tras el sorteo.';
  }
  return 'Aún no se han sorteado los cruces.';
}

/**
 * Copas sin fase de grupos: todo son eliminatorias, así que no tienen tabla aunque la liga se juegue
 * por jornadas o al superviviente.
 */
export const isKnockoutOnlyCup = (externalId: string | null | undefined) =>
  externalId === 'esp.copa_del_rey';
