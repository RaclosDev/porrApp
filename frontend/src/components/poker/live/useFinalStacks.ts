import { useState } from 'react';
import type { LiveEntry } from './liveTypes';

/** Las fichas de cada uno al finalizar; la última que falta se calcula con las que quedan. */
export function useFinalStacks(
  active: LiveEntry[],
  chipsInPlay: number,
  /** Lo que ya se había escrito antes de recargar. */
  saved?: Record<number, string>,
) {
  // Tras reabrir un torneo vuelven las que se contaron al cerrarlo.
  const [stacks, setStacks] = useState<Record<number, string>>(
    () =>
      saved ??
      Object.fromEntries(
        active.flatMap(({ playerId, finalChips }) =>
          finalChips == null ? [] : [[playerId, String(finalChips)]],
        ),
      ),
  );
  const emptyStacks = active.filter((entry) => !stacks[entry.playerId]?.trim());
  const enteredStacks = active
    .filter((entry) => stacks[entry.playerId]?.trim())
    .map((entry) => Number(stacks[entry.playerId]));
  const remainingChips = chipsInPlay - enteredStacks.reduce((sum, value) => sum + value, 0);
  const autoPlayerId =
    emptyStacks.length === 1 &&
    enteredStacks.every((value) => Number.isSafeInteger(value) && value >= 0) &&
    remainingChips >= 0
      ? emptyStacks[0].playerId
      : null;
  const displayedStacks = { ...stacks };
  if (autoPlayerId !== null) displayedStacks[autoPlayerId] = String(remainingChips);

  const finalStacks = active.map((entry) => ({
    playerId: entry.playerId,
    chips: Number(displayedStacks[entry.playerId] ?? 0),
  }));
  const totalFinal = finalStacks.reduce((sum, stack) => sum + stack.chips, 0);
  const valid =
    active.every(
      (entry) =>
        displayedStacks[entry.playerId]?.trim() !== '' &&
        displayedStacks[entry.playerId] !== undefined,
    ) &&
    finalStacks.every((stack) => Number.isSafeInteger(stack.chips) && stack.chips >= 0) &&
    totalFinal === chipsInPlay;

  return {
    /** Lo escrito a mano. */
    typed: stacks,
    /** Lo que se ve en cada casilla, con la calculada incluida. */
    shown: displayedStacks,
    set: (playerId: number, text: string) =>
      setStacks((current) => ({ ...current, [playerId]: text })),
    autoPlayerId,
    final: finalStacks,
    total: Number.isFinite(totalFinal) ? totalFinal : 0,
    /** Todas puestas y suman las que hay en juego. */
    valid,
  };
}
