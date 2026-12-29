import { useState } from 'react';
import { keep, kept } from '../utils/keptRound';

/** Como `useState`, para algo elegido en la pantalla que se conserva al volver atrás o recargar. */
export function useKeptChoice(name: string, leagueId: string | null) {
  const [choice, setChoice] = useState(() => kept(name, leagueId));
  const choose = (next: string | null) => {
    setChoice(next);
    keep(name, leagueId, next);
  };
  return [choice, choose] as const;
}
