import { useCallback, useEffect, useState } from 'react';

const PREFIX = 'board-table:';
const MAX_UNDO = 100;

interface Kept<T> {
  now: T;
  past: T[];
}

function read<T>(key: string): Kept<T> | null {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') as Kept<T> | null;
  } catch {
    return null;
  }
}

/**
 * Lo que va pasando en la mesa, solo en este dispositivo: si se cierra la app, sigue ahí, y cada cambio se deshace.
 * Con otra `key` (la partida siguiente) empieza de cero.
 */
export function useTableState<T>(key: string, initial: () => T) {
  const [held, setHeld] = useState(() => ({
    key,
    ...(read<T>(key) ?? { now: initial(), past: [] }),
  }));
  let current = held;
  if (held.key !== key) {
    current = { key, ...(read<T>(key) ?? { now: initial(), past: [] }) };
    setHeld(current);
  }
  useEffect(() => {
    try {
      localStorage.setItem(
        PREFIX + held.key,
        JSON.stringify({ now: held.now, past: held.past.slice(-20) }),
      );
    } catch {
      // Sin sitio en el dispositivo: la partida sigue, solo que no sobrevive a cerrar la app.
    }
  }, [held]);
  const change = useCallback(
    (next: (now: T) => T) =>
      setHeld((state) => ({
        ...state,
        now: next(state.now),
        past: [...state.past, state.now].slice(-MAX_UNDO),
      })),
    [],
  );
  const undo = useCallback(
    () =>
      setHeld((state) =>
        state.past.length
          ? { ...state, now: state.past[state.past.length - 1], past: state.past.slice(0, -1) }
          : state,
      ),
    [],
  );
  /** Cómo estaba justo antes de lo último; sin él, no hay nada que deshacer. */
  const before = current.past[current.past.length - 1] as T | undefined;
  return { now: current.now, change, undo, before, canUndo: current.past.length > 0 };
}

/** Al terminar la partida, lo suyo sobra. */
export function forgetTable(matchId: number) {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(`${PREFIX}${matchId}:`))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Sin acceso al almacenamiento no hay nada que borrar.
  }
}
