import { CARD_SEGMENTS } from '../../../utils/fights';
import { CREATE_LEAGUE_DRAFT_KEY } from '../../../utils/drafts';
import type { ScoringDraft } from '../../../utils/scoringRules';
import { LOCK_UNIT_MINUTES } from '../../groups/custom/lockModes';
import {
  ALL_MATCHES,
  type PickMode,
  type SelectionValue,
} from '../../matchSelection/matchSelection';
import { EVENT_SERIES_LABELS, SPORT_LABELS } from './competitions';
import { POOL_FORMAT_ORDER } from './formats';
import { emptyDraft, type LeagueDraft } from './leagueDraft';
import { SEASON_PHASE_ORDER } from './seasonPhases';
import { TENNIS_DRAW_LABELS, TENNIS_SCOPE_LABELS } from './tennis';

type Check = (value: unknown) => boolean;
const isString: Check = (value) => typeof value === 'string';
const isNumber: Check = (value) => typeof value === 'number';
const isBoolean: Check = (value) => typeof value === 'boolean';
const oneOf =
  (options: readonly unknown[]): Check =>
  (value) =>
    options.includes(value);
const listOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check);
const isIds = listOf(isNumber);

/** Qué valor vale en cada campo guardado; el que no pasa se queda como en un borrador vacío. */
const VALID: Record<Exclude<keyof LeagueDraft, 'scoring' | 'matches'>, Check> = {
  sport: oneOf(Object.keys(SPORT_LABELS)),
  competitionId: isNumber,
  custom: isBoolean,
  customName: isString,
  poolFormat: oneOf(POOL_FORMAT_ORDER),
  seasonPhases: listOf(oneOf(SEASON_PHASE_ORDER)),
  phasesCompetitionId: isNumber,
  lockMode: isString,
  lockAmount: isString,
  lockUnit: oneOf(Object.keys(LOCK_UNIT_MINUTES)),
  lockDate: isString,
  customScoring: isBoolean,
  pichichi: isBoolean,
  matchesCompetitionId: isNumber,
  tennisDraw: oneOf(Object.keys(TENNIS_DRAW_LABELS)),
  tennisScope: oneOf(Object.keys(TENNIS_SCOPE_LABELS)),
  eventSeries: oneOf(Object.keys(EVENT_SERIES_LABELS)),
  cardSegments: listOf(oneOf(CARD_SEGMENTS)),
  entryFee: isBoolean,
  feeByRound: isBoolean,
  roundFee: isString,
  name: isString,
  rules: isString,
  image: (value) => typeof value === 'string' && value.startsWith('data:image/'),
  creationKey: isString,
  sentRequest: isString,
};

function storedMatches(value: unknown): SelectionValue {
  const matches = value as Partial<SelectionValue> | undefined;
  const valid =
    matches &&
    ['ALL', 'TEAMS', 'PICK'].includes(matches.mode as PickMode) &&
    [matches.teamIds, matches.included, matches.excluded].every(isIds);
  if (!valid) return ALL_MATCHES;
  return {
    ...(matches as SelectionValue),
    // Un borrador de antes de poder juntar competiciones: solo la principal.
    competitionIds: isIds(matches.competitionIds) ? (matches.competitionIds as number[]) : [],
  };
}

/** Borrador guardado en el dispositivo; uno roto o de otra versión cuenta como vacío. */
export function readStoredDraft(): LeagueDraft {
  const base = emptyDraft();
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CREATE_LEAGUE_DRAFT_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object') return base;
    const stored = parsed as Partial<Record<keyof LeagueDraft, unknown>>;
    const fields = Object.entries(VALID)
      .map(([key, valid]) => ({ key, valid, value: stored[key as keyof LeagueDraft] }))
      .filter(({ valid, value }) => valid(value))
      .map(({ key, value }) => [key, value]);
    return {
      ...base,
      ...(Object.fromEntries(fields) as Partial<LeagueDraft>),
      scoring:
        stored.scoring && typeof stored.scoring === 'object'
          ? { ...base.scoring, ...(stored.scoring as ScoringDraft) }
          : base.scoring,
      matches: storedMatches(stored.matches),
    };
  } catch {
    return base;
  }
}

export function storeDraft(draft: LeagueDraft) {
  try {
    localStorage.setItem(CREATE_LEAGUE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Sin espacio (una imagen grande): se guarda el resto y la imagen se vuelve a elegir.
    try {
      localStorage.setItem(CREATE_LEAGUE_DRAFT_KEY, JSON.stringify({ ...draft, image: null }));
    } catch {
      /* sin almacenamiento: el borrador vive solo en memoria */
    }
  }
}

export function clearStoredDraft() {
  try {
    localStorage.removeItem(CREATE_LEAGUE_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
