import type { SeasonPhase } from '../../../types/api';
import type { DraftContext } from './competitions';
import { selectedCompetition, type LeagueDraft } from './leagueDraft';

/** Fases de una temporada completa en el orden en que se juegan, contadas a quien crea la liga. */
export const SEASON_PHASE_COPY: Record<SeasonPhase, { title: string; text: string }> = {
  STANDINGS: {
    title: 'Clasificación',
    text: 'En qué zona de la tabla acaba cada equipo.',
  },
  MATCHDAYS: {
    title: 'Jornadas',
    text: 'El marcador o el 1X2 de cada partido.',
  },
  KNOCKOUTS: {
    title: 'Eliminatorias',
    text: 'Quién pasa cada cruce.',
  },
};

export const SEASON_PHASE_ORDER: SeasonPhase[] = ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'];

/** Por qué una fase de la temporada no se puede jugar con la competición elegida, o null si se puede. */
export function seasonPhaseUnavailableReason(
  phase: SeasonPhase,
  draft: LeagueDraft,
  ctx: DraftContext,
  now: number = Date.now(),
): string | null {
  const competition = selectedCompetition(draft, ctx);
  if (!competition?.seasonPool) return 'Esta competición no se juega por fases.';
  const closes = competition.seasonPool.standingsCloseAt;
  if (phase === 'STANDINGS' && closes && Date.parse(closes) <= now)
    return 'La competición ya ha empezado.';
  if (phase === 'KNOCKOUTS' && !competition.knockoutDraw)
    return 'Sus eliminatorias aún no se pueden predecir.';
  return null;
}

/** Fases que se pueden jugar con la competición elegida, en orden. */
export const seasonPhasesAvailable = (draft: LeagueDraft, ctx: DraftContext, now?: number) =>
  SEASON_PHASE_ORDER.filter((phase) => !seasonPhaseUnavailableReason(phase, draft, ctx, now));
