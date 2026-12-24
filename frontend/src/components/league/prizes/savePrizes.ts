import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../services/apiError';
import { fetchLeaguePrizes, saveLeaguePrizes } from '../../../services/api';
import type { LeaguePrizes, PrizesConfig } from '../../../services/endpoints/prizes';
import { queryKeys } from '../../../services/queryKeys';

/** Lo guardado ahora mismo → lo que se guarda. Si choca con lo de otra persona, lanza `PrizesClash`. */
export type PrizesChange = (saved: PrizesConfig | null) => PrizesConfig;

export class PrizesClash extends Error {
  constructor() {
    super('Otra persona ha cambiado los premios. Revisa y guarda de nuevo.');
  }
}

/** Aplica el cambio sobre lo último guardado; si otra persona guarda antes, lo repite sobre lo suyo. */
export async function savePrizes(
  client: QueryClient,
  leagueId: number,
  change: PrizesChange,
): Promise<LeaguePrizes> {
  const queryKey = queryKeys.leaguePrizes(leagueId);
  let saved = client.getQueryData<LeaguePrizes>(queryKey);
  for (let retried = false; ; retried = true) {
    if (saved) {
      try {
        return await saveLeaguePrizes(leagueId, change(saved.config), saved.version);
      } catch (reason) {
        const outdated = reason instanceof ApiError && reason.status === 409;
        if (retried || !outdated) throw reason;
      }
    }
    saved = await fetchLeaguePrizes(leagueId);
    client.setQueryData(queryKey, saved);
  }
}
