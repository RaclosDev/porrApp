import { isGroupTournament } from '../../../context/leagueKind';
import type { CustomLockMode } from '../../../services/api';
import { isMatchBasedFormat } from '../../../utils/poolFormat';
import {
  BRACKET_LOCK_MODES,
  DRAWN_KNOCKOUT_LOCK_MODES,
  FIGHT_NIGHT_LOCK_MODES,
  LOCK_UNIT_MINUTES,
  matchdayLockModes,
  seasonLockModes,
  SERIES_LOCK_MODES,
  SINGLE_LOCK_MODES,
  type LockModeOption,
} from '../../groups/custom/lockModes';
import { isMultiCompetition } from '../../matchSelection/matchSelection';
import type { DraftContext } from './competitions';
import {
  isFightNights,
  isKnockoutDraw,
  isNbaDraft,
  selectedCompetition,
  type LeagueDraft,
} from './leagueDraft';

/**
 * Competición personalizada o torneo oficial con cuadro propio: se cierra cruce a cruce. El cuadro
 * del Mundial se cierra de una vez, antes del torneo.
 */
const allowsProgressiveLock = (draft: LeagueDraft, ctx: DraftContext) => {
  if (draft.custom) return true;
  const competition = selectedCompetition(draft, ctx);
  return (
    competition?.formatType === 'TOURNAMENT' && !isGroupTournament(competition.groupTournament)
  );
};

/** Cierres que admite el formato elegido. Superviviente se pronostica partido a partido: como jornadas. */
export function lockModesFor(draft: LeagueDraft, ctx: DraftContext): LockModeOption[] {
  // Cada Gran Premio se cierra al empezar su clasificación: no hay nada que elegir.
  if (draft.poolFormat == null || draft.poolFormat === 'GRAND_PRIX') return [];
  if (draft.poolFormat === 'SEASON') return seasonLockModes(draft.seasonPhases);
  if (draft.poolFormat === 'MATCH_DAY' && isFightNights(draft, ctx)) return FIGHT_NIGHT_LOCK_MODES;
  if (isMatchBasedFormat(draft.poolFormat))
    return matchdayLockModes(
      isMultiCompetition(draft.matches),
      selectedCompetition(draft, ctx)?.externalId,
      draft.custom,
    );
  if (isNbaDraft(draft, ctx)) return SERIES_LOCK_MODES;
  if (isKnockoutDraw(draft, ctx)) return DRAWN_KNOCKOUT_LOCK_MODES;
  return allowsProgressiveLock(draft, ctx) ? BRACKET_LOCK_MODES : SINGLE_LOCK_MODES;
}

/**
 * Cierre propuesto. En un cuadro con rondas, por rondas: nunca falla aunque la competición ya haya
 * empezado. Sin rondas, al empezar el primer partido.
 */
export function defaultLockMode(draft: LeagueDraft, ctx: DraftContext): CustomLockMode | null {
  const modes = lockModesFor(draft, ctx);
  if (modes.length === 0) return null;
  if (draft.poolFormat === 'MATCH_DAY' && isFightNights(draft, ctx)) return 'PER_ROUND';
  if (isMatchBasedFormat(draft.poolFormat) || isNbaDraft(draft, ctx)) return 'PER_MATCH';
  return modes.some((item) => item.value === 'PER_ROUND') ? 'PER_ROUND' : 'FIRST_MATCH';
}

/**
 * Nadie ha tocado las reglas de una competición oficial: valen las habituales y no hace falta parar en su
 * paso (se ven y se cambian en el resumen).
 */
export const hasUsualRules = (draft: LeagueDraft, ctx: DraftContext) =>
  !draft.custom &&
  !draft.customScoring &&
  !draft.entryFee &&
  !draft.pichichi &&
  draft.lockMode !== 'FIXED_DATE' &&
  draft.lockMode === defaultLockMode(draft, ctx) &&
  Number(draft.lockAmount) === 0;

export const lockOffsetMinutes = (draft: LeagueDraft) =>
  Number(draft.lockAmount.trim()) * LOCK_UNIT_MINUTES[draft.lockUnit];
