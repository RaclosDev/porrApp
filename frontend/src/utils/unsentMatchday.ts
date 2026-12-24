/** Lo que solo hace falta al enviar predicciones pendientes: fuera de `matchday`, que va en el arranque. */
import type { MatchdayFixture, MatchdayPredictionInput } from '../types/api';
import {
  editDraft,
  EMPTY_PREDICTION,
  mergeDraftWithServer,
  roundLabelFor,
  unsentCount,
  unsentIds,
  type Draft,
  type MergedDraft,
} from './matchday';

/** Lo elegido sin red no se envía si después se cambió desde otro dispositivo. */
export const OVERRIDDEN_TEXT = 'Se ha quedado lo que guardaste después en otro dispositivo.';

/**
 * Los partidos con lo que se acaba de guardar, sin esperar a pedirlos otra vez: si se corta la red justo
 * entonces, lo siguiente que se elija parte de lo que de verdad hay en el servidor.
 */
export const withSent =
  (items: MatchdayPredictionInput[]) =>
  (fixtures: unknown): unknown =>
    Array.isArray(fixtures)
      ? (fixtures as MatchdayFixture[]).map((fixture) => {
          const item = items.find(({ matchId }) => matchId === fixture.matchId);
          if (!item) return fixture;
          return {
            ...fixture,
            predSign: item.sign,
            predHomeScore: item.homeScore,
            predAwayScore: item.awayScore,
            ...(item.method === undefined
              ? {}
              : { predMethod: item.method, predRound: item.round ?? null }),
          };
        })
      : fixtures;

/** Aviso de lo que no llegó a guardarse; `removed`, las de partidos que han quitado de la liga. */
export const discardedText = (count: number, removed = 0) => {
  if (count === 1)
    return `Una predicción no se guardó: ${removed ? 'ese partido ya no está en la liga' : 'el partido ya estaba cerrado'}.`;
  const reason =
    removed === 0
      ? 'los partidos ya estaban cerrados'
      : removed === count
        ? 'esos partidos ya no están en la liga'
        : 'los partidos ya estaban cerrados o ya no están en la liga';
  return `${count} predicciones no se guardaron: ${reason}.`;
};

/**
 * Superviviente: una sola elección por jornada, porque con dos el servidor rechaza el envío entero. Si el
 * borrador trae más (sin red, desde dos pestañas), se queda una y las demás se vacían.
 */
export function onePickPerRound(fixtures: MatchdayFixture[], merged: MergedDraft): MergedDraft {
  const unsent = new Set(unsentIds(merged.draft));
  const kept = new Map<string, MatchdayFixture>();
  const cleared: Draft = {};
  for (const fixture of fixtures) {
    if (!unsent.has(String(fixture.matchId))) continue;
    const round = roundLabelFor(fixture);
    const previous = kept.get(round);
    if (previous) cleared[previous.matchId] = EMPTY_PREDICTION;
    kept.set(round, fixture);
  }
  if (Object.keys(cleared).length === 0) return merged;
  return {
    ...merged,
    draft: editDraft(merged.draft, fixtures, cleared),
    predictions: { ...merged.predictions, ...cleared },
  };
}

/**
 * El borrador sin lo que el servidor ya no admite, con la temporada entera a la vista: lo de partidos
 * cerrados y lo de los que ya no están en la liga.
 */
export function withoutClosed(season: MatchdayFixture[], draft: Draft): MergedDraft {
  const merged = mergeDraftWithServer(season, draft);
  const inLeague = new Set(season.map((fixture) => String(fixture.matchId)));
  const rest = Object.fromEntries(Object.entries(merged.draft).filter(([id]) => inLeague.has(id)));
  const removed = unsentCount(merged.draft) - unsentCount(rest);
  return { ...merged, draft: rest, discarded: merged.discarded + removed, removed };
}
