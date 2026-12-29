import { patchPageState } from '../services/dialogHistory';

/**
 * Jornada elegida en Ranking o en Jornadas, guardada en su entrada del historial: al volver atrás o recargar se
 * abre en la misma, y al entrar de nuevo desde el menú, en la actual. También la de un torneo y la pestaña de un
 * cuadro propio, con su clave en `group`.
 */
const MAX_AGE = 30 * 60_000;

interface Kept {
  group: string;
  label: string;
  at: number;
}

const stateOf = () => window.history.state as { round?: Kept } | null;

export function keepRound(group: string | null, label: string | null): void {
  const round = group && label ? { group, label, at: Date.now() } : undefined;
  patchPageState({ round });
}

export function keptRound(group: string | null): string | null {
  const round = stateOf()?.round;
  return round && round.group === group && Date.now() - round.at < MAX_AGE ? round.label : null;
}
