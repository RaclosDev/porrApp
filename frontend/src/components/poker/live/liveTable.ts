import type { BlindLevel, PokerExtra, PokerSession } from '../../../services/endpoints/poker';
import type { Standing } from '../PokerCloseDialog';
import { buyUntil } from '../pokerFormat';
import type { LiveClock, LiveEntry } from './liveTypes';

/** Si aún se puede comprar ese extra en este momento del torneo, sin mirar el máximo. */
export function buyOpen(
  clock: LiveClock | null | undefined,
  levels: BlindLevel[],
  extra: PokerExtra | null,
): extra is PokerExtra {
  return Boolean(
    clock && extra && clock.remainingMs > 0 && clock.level < buyUntil(levels, extra.throughLevel),
  );
}

/** Tiempo que queda para comprar ese extra: el resto del nivel y los siguientes hasta su corte. */
function timeToBuy(
  clock: LiveClock | null | undefined,
  levels: BlindLevel[],
  extra: PokerExtra | null,
) {
  const end = extra && buyUntil(levels, extra.throughLevel);
  if (!clock || !end || clock.remainingMs === 0 || clock.level >= end) return null;
  return levels
    .slice(clock.level + 1, end)
    .reduce((sum, level) => sum + level.minutes * 60_000, clock.remainingMs);
}

/** Las cuentas atrás de recompras y add-on; si acaban a la vez, una sola. */
export function buyTimersOf(
  clock: LiveClock | null | undefined,
  { levels, rebuy, addOn }: PokerSession['settings'],
) {
  const rebuyLeft = timeToBuy(clock, levels, rebuy);
  const addOnLeft = timeToBuy(clock, levels, addOn);
  if (rebuyLeft !== null && rebuyLeft === addOnLeft) {
    return [{ key: 'both', label: 'Recompras y add-on', ms: rebuyLeft, icons: ['bullet', 'bag'] }];
  }
  return [
    rebuyLeft !== null && { key: 'rebuy', label: 'Recompras', ms: rebuyLeft, icons: ['bullet'] },
    addOnLeft !== null && { key: 'addOn', label: 'Add-on', ms: addOnLeft, icons: ['bag'] },
  ].filter((timer) => timer !== false);
}

/** Clasificación al cerrar: los que siguen por fichas (empates comparten puesto) y los eliminados por orden. */
export function closingStandings(
  session: PokerSession,
  survivors: { entry: LiveEntry; chips: number }[],
  pact: boolean,
): Standing[] {
  const rows: Standing[] = survivors.map(({ entry, chips: own }) => ({
    ...(pact && { chips: own }),
    place: 1 + survivors.filter((other) => other.chips > own).length,
    playerId: entry.playerId,
    name: entry.name,
    tied: survivors
      .filter((other) => other.chips === own)
      .map((other) => other.entry.playerId)
      .sort((a, b) => a - b),
  }));
  session.eliminations.forEach((playerId, index) => {
    const entry = session.entries.find((candidate) => candidate.playerId === playerId);
    if (entry) {
      rows.push({
        place: session.entries.length - index,
        playerId,
        name: entry.name,
        tied: [playerId],
      });
    }
  });
  return rows.sort((a, b) => a.place - b.place);
}
