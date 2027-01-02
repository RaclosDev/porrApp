import type { CreateGroupRequest } from '../../../services/api';
import { localToIso } from '../../../utils/deviceTime';
import { CARD_SEGMENTS } from '../../../utils/fights';
import { parseEuros } from '../../../utils/prizes';
import { defaultScoringRules, sameRules } from '../../../utils/scoringRules';
import { toRequest } from '../../matchSelection/matchSelection';
import type { DraftContext } from './competitions';
import {
  cardSelectionApplies,
  matchSelectionApplies,
  paysByRound,
  pichichiApplies,
  scoringEditable,
  selectedCompetition,
  type LeagueDraft,
} from './leagueDraft';
import { lockOffsetMinutes } from './lock';
import { draftRules } from './scoring';
import { SEASON_PHASE_ORDER } from './seasonPhases';
import { TENNIS_TOUR, tennisCompetition } from './tennis';

/** Puntuación que se envía: solo si se ha personalizado y difiere de la de por defecto. */
export function customScoringRules(draft: LeagueDraft, ctx: DraftContext) {
  if (!draft.customScoring || !scoringEditable(draft)) return undefined;
  const rules = draftRules(draft, ctx);
  return rules && !sameRules(rules, defaultScoringRules(draft.sport)) ? rules : undefined;
}

/** Los partidos que entran en la liga; sin nada que decir (todos los de la competición), nada. */
function matchSelectionRequest(
  draft: LeagueDraft,
  ctx: DraftContext,
): CreateGroupRequest['matchSelection'] {
  const tennis = selectedCompetition(draft, ctx)?.tennis;
  if (tennis && draft.tennisScope)
    return {
      mode: 'ALL',
      tennisScope: draft.tennisScope,
      tennisTour: TENNIS_TOUR[draft.tennisDraw],
    };
  if (tennis) {
    const women =
      draft.tennisDraw === 'BOTH' ? tennisCompetition(ctx, tennis.tournamentId, 'WOMEN') : null;
    return women && draft.competitionId != null
      ? { mode: 'ALL', competitionIds: [draft.competitionId, women.id] }
      : undefined;
  }
  if (!matchSelectionApplies(draft, ctx)) return undefined;
  const selection =
    draft.matches.mode === 'ALL' ? { mode: 'ALL' as const } : toRequest(draft.matches);
  if (!cardSelectionApplies(draft, ctx)) return selection.mode === 'ALL' ? undefined : selection;
  const series = selection.mode === 'ALL' ? draft.eventSeries : null;
  // UFC: sin las tres partes de la cartelera, las elegidas (en el orden de la velada).
  const segments =
    draft.cardSegments.length < CARD_SEGMENTS.length
      ? CARD_SEGMENTS.filter((segment) => draft.cardSegments.includes(segment))
      : null;
  if (selection.mode === 'ALL' && !series && !segments) return undefined;
  return {
    ...selection,
    ...(series && { eventSeries: series }),
    ...(segments && { cardSegments: segments }),
  };
}

/** Petición de creación; da por hecho que todos los pasos son válidos. */
export function buildCreateRequest(draft: LeagueDraft, ctx: DraftContext): CreateGroupRequest {
  const request: CreateGroupRequest = {
    name: draft.name.trim(),
    competitionId: selectedCompetition(draft, ctx)?.id ?? null,
    poolFormat: draft.poolFormat ?? 'MATCH_DAY',
    pichichi: pichichiApplies(draft, ctx) && draft.pichichi,
  };
  if (draft.custom) {
    request.customCompetitionName = draft.customName.trim();
    // El deporte decide si se puede predecir el empate; «Otro deporte» se juega con empate.
    if (draft.sport && draft.sport !== 'OTHER') request.customSport = draft.sport;
  }
  const rules = draft.rules.trim();
  if (rules) request.rules = rules;
  if (draft.entryFee) request.entryFee = true;
  if (paysByRound(draft)) request.roundFeeCents = parseEuros(draft.roundFee) ?? undefined;
  const matchSelection = matchSelectionRequest(draft, ctx);
  if (matchSelection) request.matchSelection = matchSelection;
  if (draft.poolFormat === 'SEASON') {
    request.seasonPhases = SEASON_PHASE_ORDER.filter((phase) => draft.seasonPhases.includes(phase));
  }
  const scoring = customScoringRules(draft, ctx);
  if (scoring) request.scoring = scoring;
  if (draft.lockMode) {
    request.lockMode = draft.lockMode;
    if (draft.lockMode === 'FIXED_DATE') request.lockDate = localToIso(draft.lockDate) ?? undefined;
    else request.lockOffsetMinutes = lockOffsetMinutes(draft);
  }
  return request;
}

/** Identificador aleatorio para la cabecera `Idempotency-Key`. */
export function newCreationKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** La imagen guardada en el borrador, lista para subir. Sin `fetch`: la CSP no admite `data:`. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64 = ''] = dataUrl.split(',');
  const type = /^data:([^;]+)/.exec(header)?.[1] ?? 'image/jpeg';
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type });
}
