import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { BoardMatch, BoardSide, BoardValue } from '../../../services/endpoints/board';
import { useAppStore } from '../../../store/useAppStore';
import { newRequestId } from '../../../utils/requestId';
import { sameValues } from './draft';
import { confirmAnother, roundName } from './lateRound';
import type { KeptForms, RoundActions, SheetActions } from './sheetTypes';

interface UnsentRound {
  /** La clave con la que se envía: reintentarla no la duplica aunque la respuesta se perdiera. */
  id: string;
  /** La que tocaba al apuntarla. */
  number: number;
  values: BoardValue[];
  sending?: boolean;
  /** Después se ha apuntado otra propia con su número: la que hay en la hoja no es esta. */
  taken?: boolean;
}

const NONE: UnsentRound[] = [];

/**
 * Las rondas enviadas que aún no están en la hoja, por cuenta y partida. Fuera de la pantalla, porque se puede
 * salir y volver con una de camino; y en el dispositivo, por si se recarga.
 */
const stored = new Map<string, UnsentRound[]>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function roundsOf(key: string, kept?: KeptForms) {
  let rounds = stored.get(key);
  if (!rounds) {
    rounds = (kept?.read('unsent')?.value as UnsentRound[] | undefined) ?? NONE;
    stored.set(key, rounds);
  }
  return rounds;
}

/** Las rondas de camino y las que no han llegado: apuntar, reintentar en orden o descartar. */
export function useUnsentRounds(match: BoardMatch, doing?: SheetActions) {
  const kept = doing?.kept;
  const userId = useAppStore((state) => state.userId);
  const key = `${userId}:${match.id}`;
  const rounds = useSyncExternalStore(subscribe, () => roundsOf(key, kept));
  const change = useCallback(
    (update: (rounds: UnsentRound[]) => UnsentRound[]) => {
      const next = update(roundsOf(key, kept));
      stored.set(key, next);
      const value = next.map(({ sending: _, ...round }) => round);
      kept?.write('unsent', next.length ? JSON.stringify({ value, base: '', saved: '' }) : null);
      listeners.forEach((listener) => listener());
    },
    [key, kept],
  );

  const waiting = rounds.filter(
    (round) =>
      !round.sending &&
      round.values.every(({ sideId }) => match.sides.some((side) => side.id === sideId)),
  );
  // Se perdió la respuesta, o la ha apuntado otro: ya está en la hoja.
  const isSaved = ({ number, values, taken }: UnsentRound) =>
    !taken && !!match.entries[number - 1] && sameValues(values, match.entries[number - 1].values);
  const missing = waiting.filter((round) => !isSaved(round));
  const saved = waiting
    .filter(isSaved)
    .map((round) => round.id)
    .join();
  useEffect(() => {
    if (saved) change((all) => all.filter((round) => !saved.split(',').includes(round.id)));
  }, [saved, change]);

  // El formulario abierto cuenta como propias también las reintentadas.
  const track = useRef<Parameters<RoundActions['follow']>[0] | null>(null);
  const follow: RoundActions['follow'] = useCallback((next) => {
    track.current = next;
    return () => {
      if (track.current === next) track.current = null;
    };
  }, []);
  // La que volvió a las casillas: si se apunta tal cual, es un reintento.
  const returned = useRef<UnsentRound | null>(null);

  const deliver = async (
    { id, values }: UnsentRound,
    seen: number,
    takeBack?: () => boolean,
  ): Promise<boolean> => {
    const ok = await doing!.add(values, seen, id);
    const rest = roundsOf(key, kept).filter((round) => round.id !== id);
    if (ok || (rest.length === 0 && takeBack?.())) change(() => rest);
    else {
      change((all) => all.map((one) => (one.id === id ? { ...one, sending: false } : one)));
    }
    return ok;
  };

  const send: RoundActions['send'] = async ({ number, values }, takeBack) => {
    const before = returned.current;
    returned.current = null;
    const again = before?.number === number && sameValues(values, before.values);
    const round = { id: again ? before.id : newRequestId(), number, values, sending: true };
    change((all) => [
      ...all.map((one) => (one.number === number ? { ...one, taken: true } : one)),
      round,
    ]);
    return deliver(round, match.entries.length, () => {
      if (!takeBack()) return false;
      returned.current = round;
      return true;
    });
  };

  const retry = async () => {
    const count = match.entries.length;
    // También si después se apuntó otra igual con su número: puede ser la misma, escrita de nuevo.
    const doubtful = ({ number, values, taken }: UnsentRound) =>
      number <= count && (!taken || sameValues(values, match.entries[number - 1].values));
    if (missing.some(doubtful)) {
      if (!(await confirmAnother(match))) return;
    }
    const ids = missing.map((round) => round.id);
    change((all) =>
      all.map((round) => (ids.includes(round.id) ? { ...round, sending: true } : round)),
    );
    const through = track.current ?? ((job: () => Promise<boolean>) => job());
    for (const round of missing) void through(() => deliver(round, count));
  };

  return {
    missing,
    send,
    follow,
    retry: () => void retry(),
    discard: () => change((all) => all.filter((round) => round.sending)),
  };
}

/** Las que faltan, una por línea; si dos esperaban el mismo número, la de después es la siguiente. */
export function roundTexts(
  match: BoardMatch,
  label: (side: BoardSide) => string,
  rounds: UnsentRound[],
) {
  let last = 0;
  return rounds.map((round) => {
    last = Math.max(round.number, last + 1);
    return roundText(match, label, { ...round, number: last });
  });
}

/** «ronda 1: 10 · 11 · 12»; de un toque, quién la ganó; en bazas, pedidas/hechas. */
function roundText(
  match: BoardMatch,
  label: (side: BoardSide) => string,
  { number, values }: UnsentRound,
) {
  const winner = values.every((value) => !value.points) && values.find((value) => value.won);
  const shown = match.sides
    .filter((side) => !winner || side.id === winner.sideId)
    .map((side) => {
      const value = values.find((item) => item.sideId === side.id);
      if (winner) return label(side);
      return match.rules.mode === 'BIDS'
        ? `${value?.extras?.bid ?? 0}/${value?.extras?.made ?? 0}`
        : (value?.points ?? 0);
    });
  return `${roundName(match)} ${number}: ${shown.join(' · ')}`;
}
