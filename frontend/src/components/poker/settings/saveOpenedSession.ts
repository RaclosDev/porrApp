import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../services/apiError';
import {
  fetchPokerLeague,
  savePokerSession,
  type PokerLeagueData,
  type PokerPlace,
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
      throw new Error('Otra persona ha cambiado el torneo. Revisa y guarda de nuevo.');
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
