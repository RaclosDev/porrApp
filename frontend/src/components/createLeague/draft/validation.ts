import { LEAGUE_NAME_MAX } from '../../../utils/constants';
import { parseEuros } from '../../../utils/prizes';
import { MAX_LOCK_OFFSET_MINUTES } from '../../groups/custom/lockModes';
import { selectionError } from '../../matchSelection/matchSelection';
import type { DraftContext } from './competitions';
import {
  hasCompetition,
  isFightNights,
  matchSelectionApplies,
  paysByRound,
  selectedCompetition,
  type LeagueDraft,
} from './leagueDraft';
import { lockOffsetMinutes } from './lock';
import { draftRules } from './scoring';
import { seasonPhasesAvailable } from './seasonPhases';

export const LEAGUE_STEPS = [
  { id: 'sport', label: 'Deporte' },
  { id: 'competition', label: 'Competición' },
  { id: 'format', label: 'Modo de juego' },
  { id: 'rules', label: 'Reglas' },
  { id: 'identity', label: 'Identidad' },
  { id: 'summary', label: 'Resumen' },
] as const;

export type LeagueStepId = (typeof LEAGUE_STEPS)[number]['id'];

export const NAME_MAX = LEAGUE_NAME_MAX;

export const CUSTOM_NAME_MAX = 100;

export const RULES_MAX = 8000;

/** Errores del paso por campo; vacío si se puede seguir. */
export type StepErrors = Partial<
  Record<
    | 'sport'
    | 'competition'
    | 'customName'
    | 'poolFormat'
    | 'seasonPhases'
    | 'matches'
    | 'cardSegments'
    | 'lockDate'
    | 'lockAmount'
    | 'scoring'
    | 'roundFee'
    | 'name'
    | 'rules',
    string
  >
>;

/** Control de cada campo: se enfoca cuando tiene un error y enlaza su mensaje. */
export const FIELD_IDS: Record<keyof StepErrors, string> = {
  sport: 'cl-field-sport',
  competition: 'cl-field-competition',
  customName: 'cl-custom-name',
  poolFormat: 'cl-field-format',
  seasonPhases: 'cl-field-season-phases',
  matches: 'cl-field-matches',
  cardSegments: 'cl-field-card-segments',
  lockDate: 'cl-lock-date',
  lockAmount: 'cl-lock-amount',
  scoring: 'cl-field-scoring',
  roundFee: 'cl-round-fee',
  name: 'cl-name',
  rules: 'cl-rules',
};

const FIRST_MATCH_FORMAT = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export const errorId = (fieldId: string) => `${fieldId}-error`;

/** Lo que mira cada paso: el borrador, las competiciones y la hora. */
type StepCheck = (draft: LeagueDraft, ctx: DraftContext, now: Date) => StepErrors;

const competitionErrors: StepCheck = (draft, ctx) => {
  if (!hasCompetition(draft, ctx)) return { competition: 'Elige una competición.' };
  if (!draft.custom) return {};
  const name = draft.customName.trim();
  if (!name) return { customName: 'Ponle nombre a tu competición.' };
  return name.length > CUSTOM_NAME_MAX
    ? { customName: `Como máximo ${CUSTOM_NAME_MAX} caracteres.` }
    : {};
};

const formatErrors: StepCheck = (draft, ctx, now) => {
  if (!draft.poolFormat) return { poolFormat: 'Elige un modo de juego.' };
  if (draft.poolFormat === 'SEASON') {
    const available = seasonPhasesAvailable(draft, ctx, now.getTime());
    return draft.seasonPhases.some((phase) => available.includes(phase))
      ? {}
      : { seasonPhases: 'Marca al menos una fase.' };
  }
  if (!matchSelectionApplies(draft, ctx)) return {};
  const errors: StepErrors = {};
  const cards = isFightNights(draft, ctx);
  const problem =
    cards && draft.matches.mode !== 'ALL' && !draft.matches.included.length
      ? 'Elige una velada.'
      : selectionError(draft.matches);
  if (problem) errors.matches = problem;
  if (cards && !draft.cardSegments.length)
    errors.cardSegments = 'Marca al menos una parte de la cartelera.';
  return errors;
};

/** Por qué no vale la fecha de cierre, o null si vale. */
function lockDateError(draft: LeagueDraft, ctx: DraftContext, now: Date): string | null {
  if (!draft.lockDate) return 'Elige la fecha y la hora de cierre.';
  const closesAt = Date.parse(draft.lockDate);
  if (Number.isNaN(closesAt) || closesAt <= now.getTime())
    return 'La fecha de cierre tiene que ser futura.';
  // Cerrar después del primer cruce dejaría rellenar el cuadro sabiendo ya resultados.
  const firstMatch =
    draft.poolFormat && selectedCompetition(draft, ctx)?.bracketClosesAt?.[draft.poolFormat];
  return firstMatch && closesAt > Date.parse(firstMatch)
    ? `Tiene que ser antes del primer cruce (${FIRST_MATCH_FORMAT.format(new Date(firstMatch))}).`
    : null;
}

/** Por qué no vale el margen de cierre, o null si vale. */
function lockAmountError(draft: LeagueDraft): string | null {
  if (!/^\d+$/.test(draft.lockAmount.trim())) return 'Escribe un número entero, 0 o más.';
  return lockOffsetMinutes(draft) > MAX_LOCK_OFFSET_MINUTES
    ? 'El margen máximo es de 30 días.'
    : null;
}

const rulesErrors: StepCheck = (draft, ctx, now) => {
  const errors: StepErrors = {};
  if (draft.lockMode === 'FIXED_DATE') {
    const problem = lockDateError(draft, ctx, now);
    if (problem) errors.lockDate = problem;
  } else if (draft.lockMode) {
    const problem = lockAmountError(draft);
    if (problem) errors.lockAmount = problem;
  }
  if (draft.customScoring && !draftRules(draft, ctx))
    errors.scoring = 'Revisa la puntuación: hay valores no válidos.';
  const fee = parseEuros(draft.roundFee) ?? 0;
  if (paysByRound(draft) && (fee <= 0 || fee > 1_000_000))
    errors.roundFee = 'Entre 0,01 € y 10.000 €, con dos decimales como mucho.';
  return errors;
};

const identityErrors: StepCheck = (draft) => {
  const errors: StepErrors = {};
  const name = draft.name.trim();
  if (!name) errors.name = 'Ponle nombre a la liga.';
  else if (name.length > NAME_MAX) errors.name = `Como máximo ${NAME_MAX} caracteres.`;
  if (draft.rules.length > RULES_MAX) errors.rules = `Como máximo ${RULES_MAX} caracteres.`;
  return errors;
};

const STEP_CHECKS: Record<LeagueStepId, StepCheck> = {
  sport: (draft) => (draft.sport ? {} : { sport: 'Elige un deporte.' }),
  competition: competitionErrors,
  format: formatErrors,
  rules: rulesErrors,
  identity: identityErrors,
  summary: () => ({}),
};

export const validateStep = (
  step: LeagueStepId,
  draft: LeagueDraft,
  ctx: DraftContext,
  now: Date = new Date(),
): StepErrors => STEP_CHECKS[step](draft, ctx, now);

/** Primer paso con algo pendiente; el resumen si todo está listo. */
export function firstIncompleteStep(draft: LeagueDraft, ctx: DraftContext, now?: Date): number {
  const index = LEAGUE_STEPS.findIndex(
    (step) => Object.keys(validateStep(step.id, draft, ctx, now)).length > 0,
  );
  return index === -1 ? LEAGUE_STEPS.length - 1 : index;
}
