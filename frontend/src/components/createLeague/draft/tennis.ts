import type { Competition, TennisInfo, TennisScope, TennisTour } from '../../../types/api';
import type { DraftContext } from './competitions';

/** Cuadro de un torneo de tenis que entra en la liga. */
export type TennisDraw = 'MEN' | 'WOMEN' | 'BOTH';

export const TENNIS_DRAW_LABELS: Record<TennisDraw, string> = {
  MEN: 'Masculino',
  WOMEN: 'Femenino',
  BOTH: 'Los dos',
};

/** Tenis: qué torneos sigue una liga de varios (sin alcance, un solo torneo). */
export const TENNIS_SCOPE_LABELS: Record<TennisScope, string> = {
  ALL: 'Todos los torneos',
  GRAND_SLAMS: 'Solo los Grand Slams',
  MASTERS_1000: 'Solo los Masters 1000, WTA 1000 y Finals',
};

/** Tenis con varios torneos: los cuadros que sigue, por circuito. */
export const TENNIS_TOUR_LABELS: Record<TennisDraw, string> = {
  BOTH: 'ATP y WTA',
  MEN: 'Solo ATP',
  WOMEN: 'Solo WTA',
};

const TENNIS_SCOPE_LEVELS: Record<TennisScope, TennisInfo['level'][]> = {
  ALL: ['GRAND_SLAM', 'MASTERS_1000', 'FINALS'],
  GRAND_SLAMS: ['GRAND_SLAM'],
  MASTERS_1000: ['MASTERS_1000', 'FINALS'],
};

export const TENNIS_TOUR: Record<TennisDraw, TennisTour> = {
  MEN: 'ATP',
  WOMEN: 'WTA',
  BOTH: 'BOTH',
};

const startTime = (competition: Competition) => {
  const time = Date.parse(competition.tennis?.startDate ?? '');
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
};

/**
 * Cuadros de tenis de un alcance y un cuadro, el próximo primero (los terminados al final): el primero es
 * la competición principal de la liga.
 */
export function tennisScopeCompetitions(
  ctx: DraftContext,
  scope: TennisScope,
  draw: 'MEN' | 'WOMEN',
): Competition[] {
  return ctx.competitions
    .filter(
      (item) =>
        item.tennis &&
        item.tennis.draw === draw &&
        TENNIS_SCOPE_LEVELS[scope].includes(item.tennis.level),
    )
    .sort((a, b) => Number(a.finished) - Number(b.finished) || startTime(a) - startTime(b));
}

/** Cuadros que se pueden elegir en una liga de varios torneos: los dos si alguno tiene femenino. */
export function tennisScopeDrawChoices(ctx: DraftContext, scope: TennisScope): TennisDraw[] {
  const men = tennisScopeCompetitions(ctx, scope, 'MEN').length > 0;
  const women = tennisScopeCompetitions(ctx, scope, 'WOMEN').length > 0;
  if (men && women) return ['MEN', 'WOMEN', 'BOTH'];
  return women ? ['WOMEN'] : ['MEN'];
}

/** Cuadro de tenis de un torneo (por su id en ESPN), si existe y no ha terminado. */
export const tennisCompetition = (
  ctx: DraftContext,
  tournamentId: number,
  draw: 'MEN' | 'WOMEN',
): Competition | undefined =>
  ctx.competitions.find(
    (item) =>
      item.tennis?.tournamentId === tournamentId && item.tennis.draw === draw && !item.finished,
  );

/** Cuadros que se pueden elegir en un torneo: los dos solo si tiene cuadro femenino. */
export function tennisDrawChoices(ctx: DraftContext, tournamentId: number): TennisDraw[] {
  const men = tennisCompetition(ctx, tournamentId, 'MEN');
  const women = tennisCompetition(ctx, tournamentId, 'WOMEN');
  if (men && women) return ['MEN', 'WOMEN', 'BOTH'];
  return women ? ['WOMEN'] : ['MEN'];
}
