/** Lo que solo hace falta al enviar predicciones pendientes: fuera de `matchday`, que va en el arranque. */
import type { MatchdayFixture } from '../types/api';
import { mergeDraftWithServer, unsentCount, type Draft, type MergedDraft } from './matchday';

/** Aviso de lo que no llegó a tiempo. */
export const discardedText = (count: number) =>
  count === 1
    ? 'Una predicción no se guardó: el partido ya estaba cerrado.'
    : `${count} predicciones no se guardaron: los partidos ya estaban cerrados.`;

/**
 * El borrador sin lo que el servidor ya no admite, con la temporada entera a la vista: lo de partidos
 * cerrados y lo de los que ya no están en la liga.
 */
export function withoutClosed(season: MatchdayFixture[], draft: Draft): MergedDraft {
  const merged = mergeDraftWithServer(season, draft);
  const inLeague = new Set(season.map((fixture) => String(fixture.matchId)));
  const rest = Object.fromEntries(Object.entries(merged.draft).filter(([id]) => inLeague.has(id)));
  return {
    ...merged,
    draft: rest,
    discarded: merged.discarded + unsentCount(merged.draft) - unsentCount(rest),
  };
}
