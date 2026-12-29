import type { LeagueScoring, ScoringRules, TournamentRounds } from '../../../types/api';
import {
  defaultScoringRules,
  leagueDraftToRules,
  SCORING_MAX_POINTS,
} from '../../../utils/scoringRules';
import type { DraftContext } from './competitions';
import {
  isFightNights,
  isKnockoutDraw,
  isNbaDraft,
  rulesSport,
  selectedCompetition,
  type LeagueDraft,
} from './leagueDraft';

const OWN_BRACKET_ROUNDS: TournamentRounds = { firstRound: 'r32', thirdPlaceMatch: false };

/** La puntuación de la liga que se está creando, como la daría el servidor. */
export function draftScoring(draft: LeagueDraft, ctx: DraftContext): LeagueScoring {
  const defaults = defaultScoringRules(draft.sport);
  return {
    poolFormat: draft.poolFormat,
    pichichi: draft.pichichi,
    knockoutDraw: isKnockoutDraw(draft, ctx) && draft.poolFormat === 'KNOCKOUTS_ONLY',
    seasonPhases: draft.poolFormat === 'SEASON' ? draft.seasonPhases : undefined,
    fights: isFightNights(draft, ctx),
    nbaSeries: isNbaDraft(draft, ctx) && draft.poolFormat === 'KNOCKOUTS_ONLY',
    // En una competición propia, las reglas genéricas: no las de las series del LoL o la NFL.
    sport: rulesSport(draft),
    // Un cuadro propio no juega el tercer puesto, y al crearlo aún no se sabe cuántas rondas tendrá.
    tournamentRounds: selectedCompetition(draft, ctx)?.tournamentRounds ?? OWN_BRACKET_ROUNDS,
    editable: draft.customScoring,
    maxPoints: SCORING_MAX_POINTS,
    rules: defaults,
    defaults,
  };
}

/** Las reglas personalizadas, o null si algún campo a la vista no es válido. */
export const draftRules = (draft: LeagueDraft, ctx: DraftContext): ScoringRules | null =>
  leagueDraftToRules(draft.scoring, draftScoring(draft, ctx));
