import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../services/apiError';
import {
  editPokerResult,
  fetchPokerHistory,
  fetchPokerLeague,
  savePokerSession,
  type PokerLeagueData,
  type PokerPlace,
  type PokerResultsEdit,
  type PokerSession,
  type PokerSettings,
} from '../../../services/endpoints/poker';
import { queryKeys } from '../../../services/queryKeys';
import { openSessions } from '../pokerOptimistic';
import { sameFormat, type TournamentFormat } from './settingsDraft';

/** Por qué no se ha guardado: otra persona lo cambió (cómo ha quedado) o el torneo ya no está. */
export interface EditOutcome {
  clash?: PokerSession;
  gone?: boolean;
}

/** Lo mismo se dice al guardar los ajustes y al corregir un torneo cerrado. */
export const CLASH = 'Otra persona ha cambiado el torneo. Revisa y guarda de nuevo.';

/** El formulario del torneo lo dice junto a «Guardar cambios», no con un aviso que tape el botón. */
export class EditClash extends Error {}

interface Edit {
  /** Cómo estaba al abrir el formulario. */
  opened: TournamentFormat;
  date: string;
  settings: PokerSettings;
  place: PokerPlace | null;
  time: string | null;
}

/**
 * Guarda el torneo que se abrió, nunca otro. Si solo ha cambiado la mesa (alguien se apunta, una recompra),
 * vale con la revisión de ahora; si otra persona ha cambiado lo mismo que se edita, no se pisa.
 */
export async function saveOpenedSession(
  client: QueryClient,
  leagueId: number,
  sessionId: number,
  outcome: EditOutcome,
  { opened, date, settings, place, time }: Edit,
): Promise<PokerLeagueData> {
  const find = (data: PokerLeagueData | undefined) =>
    openSessions(data).find(({ id }) => id === sessionId);
  let latest = find(client.getQueryData<PokerLeagueData>(queryKeys.poker(String(leagueId))));
  for (let retried = false; ; retried = true) {
    if (latest && !sameFormat(opened, latest)) {
      outcome.clash = latest;
      throw new EditClash(CLASH);
    }
    try {
      if (latest) return await savePokerSession(leagueId, date, settings, latest, place, time);
    } catch (reason) {
      const outdated = reason instanceof ApiError && [404, 409].includes(reason.status);
      if (retried || !outdated) throw reason;
    }
    const data = await fetchPokerLeague(String(leagueId));
    latest = find(data);
    if (!latest) {
      outcome.gone = true;
      return data;
    }
  }
}

/** Corrige el torneo cerrado que se abrió; si otra persona lo cambió antes, no lo pisa. */
export async function saveOpenedResult(
  leagueId: number,
  opened: PokerSession,
  outcome: EditOutcome,
  changes: PokerResultsEdit,
): Promise<PokerSession[]> {
  try {
    return await editPokerResult(leagueId, opened, changes);
  } catch (reason) {
    if (!(reason instanceof ApiError && [404, 409].includes(reason.status))) throw reason;
    const data = await fetchPokerHistory(String(leagueId));
    outcome.clash = data.find(({ id }) => id === opened.id);
    outcome.gone = !outcome.clash;
    if (outcome.gone) return data;
    throw new Error(CLASH);
  }
}
