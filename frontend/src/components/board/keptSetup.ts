import { useEffect } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { readJsonDraft, removeDraft, writeDraft } from '../../utils/drafts';
import { boardToday } from './boardFormat';

type Setup = 'boardmatch' | 'boardtournament';

/** Lo elegido para la partida o el torneo que no se llegó a empezar; solo si es de la noche de hoy. */
export function readSetup<T>(kind: Setup, leagueId: number): T | undefined {
  const { userId } = useAppStore.getState();
  const kept = userId && readJsonDraft(kind, String(leagueId), userId);
  const { day, value } = (kept || {}) as { day?: string; value?: T };
  return day === boardToday() ? value : undefined;
}

export const forgetSetup = (kind: Setup, leagueId: number) =>
  removeDraft(kind, String(leagueId), useAppStore.getState().userId);

/** Guarda lo elegido mientras no se empieza; `null` lo olvida. */
export function useKeepSetup(kind: Setup, leagueId: number, value: object | null) {
  const content = value && JSON.stringify(value);
  useEffect(() => {
    const { userId } = useAppStore.getState();
    if (!content) forgetSetup(kind, leagueId);
    else if (userId)
      writeDraft(kind, String(leagueId), userId, { day: boardToday(), value: JSON.parse(content) });
  }, [kind, leagueId, content]);
}
