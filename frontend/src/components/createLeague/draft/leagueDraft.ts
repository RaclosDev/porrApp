import { isGroupTournament } from '../../../context/leagueKind';
import type { CustomLockMode } from '../../../services/api';
import type {
  CardSegment,
  EventSeries,
  PoolFormat,
  SeasonPhase,
  Sport,
  TennisScope,
} from '../../../types/api';
import { CARD_SEGMENTS } from '../../../utils/fights';
import { allowsDraw } from '../../../utils/matchday';
import { isNbaCompetition } from '../../../utils/nbaPlayoffs';
import { isMatchBasedFormat } from '../../../utils/poolFormat';
import { defaultScoringRules, toDraft, type ScoringDraft } from '../../../utils/scoringRules';
import type { LockUnit } from '../../groups/custom/lockModes';
import {
  ALL_MATCHES,
  isMultiCompetition,
  type SelectionValue,
} from '../../matchSelection/matchSelection';
import type { DraftContext, SportChoice } from './competitions';
import type { TennisDraw } from './tennis';

/** Lo que lleva elegido quien crea la liga. Se guarda tal cual en el dispositivo. */
export interface LeagueDraft {
  sport: SportChoice | null;
  /** Competición oficial elegida; null si no hay o si es personalizada. */
  competitionId: number | null;
  custom: boolean;
  customName: string;
  poolFormat: PoolFormat | null;
  /** Temporada completa: las fases que se juegan (zonas, jornadas y eliminatorias). */
  seasonPhases: SeasonPhase[];
  /** Competición de la que ya se propusieron las fases: con la misma, quedarse sin ninguna es decisión de quien crea. */
  phasesCompetitionId: number | null;
  lockMode: CustomLockMode | null;
  /** Margen tal como se escribe en el campo. */
  lockAmount: string;
  lockUnit: LockUnit;
  /** `YYYY-MM-DDTHH:mm`, para el cierre en una fecha fija. */
  lockDate: string;
  customScoring: boolean;
  scoring: ScoringDraft;
  pichichi: boolean;
  /** Partidos que entran (liga por jornadas sobre una competición oficial). */
  matches: SelectionValue;
  /** Competición a la que pertenecen los partidos elegidos: si cambia, se vuelve a todos. */
  matchesCompetitionId: number | null;
  /** Tenis: qué cuadros del torneo entran (la competición elegida es la masculina si son los dos). */
  tennisDraw: TennisDraw;
  /** Tenis: la liga sigue varios torneos (todos, Grand Slams o Masters 1000); null para uno solo. */
  tennisScope: TennisScope | null;
  /** UFC con todas las veladas: numeradas y especiales, o solo las Fight Night; null para todas. */
  eventSeries: EventSeries | null;
  /** UFC: partes de la cartelera de cada velada que entran (las tres, la velada completa). */
  cardSegments: CardSegment[];
  entryFee: boolean;
  /** La cuota se paga por jornadas, de un saldo; solo vale si la liga va por jornadas (`paysByRound`). */
  feeByRound: boolean;
  /** Cuota de cada jornada, en euros, tal como se escribe. */
  roundFee: string;
  name: string;
  rules: string;
  /** Imagen ya recortada, como data URL; se sube al crear la liga. */
  image: string | null;
  /** Clave de idempotencia del envío en curso: un reintento devuelve la misma liga. */
  creationKey: string | null;
  /** Lo que se envió con esa clave, sin el nombre: con otra cosa ya es otra liga, y necesita otra clave. */
  sentRequest: string | null;
}

export const emptyDraft = (): LeagueDraft => ({
  sport: null,
  competitionId: null,
  custom: false,
  customName: '',
  poolFormat: null,
  seasonPhases: [],
  phasesCompetitionId: null,
  lockMode: null,
  lockAmount: '0',
  lockUnit: 'hours',
  lockDate: '',
  customScoring: false,
  scoring: toDraft(defaultScoringRules(null)),
  pichichi: false,
  matches: ALL_MATCHES,
  matchesCompetitionId: null,
  tennisDraw: 'MEN',
  tennisScope: null,
  eventSeries: null,
  cardSegments: [...CARD_SEGMENTS],
  entryFee: false,
  feeByRound: false,
  roundFee: '1',
  name: '',
  rules: '',
  image: null,
  creationKey: null,
  sentRequest: null,
});

export const selectedCompetition = (draft: LeagueDraft, ctx: DraftContext) =>
  draft.custom || draft.competitionId == null
    ? null
    : (ctx.competitions.find((item) => item.id === draft.competitionId) ?? null);

export const hasCompetition = (draft: LeagueDraft, ctx: DraftContext) =>
  draft.custom || selectedCompetition(draft, ctx) != null;

/** La competición elegida se juega por veladas (la UFC), no por jornadas. */
export const isFightNights = (draft: LeagueDraft, ctx: DraftContext) =>
  selectedCompetition(draft, ctx)?.formatType === 'EVENTS';

/** La competición elegida son los playoffs de la NBA. */
export const isNbaDraft = (draft: LeagueDraft, ctx: DraftContext) =>
  isNbaCompetition(selectedCompetition(draft, ctx)?.externalId);

/** Las eliminatorias de la competición elegida se sortean ronda a ronda. */
export const isKnockoutDraw = (draft: LeagueDraft, ctx: DraftContext) =>
  Boolean(selectedCompetition(draft, ctx)?.knockoutDraw);

/**
 * Deporte cuyas reglas sigue la liga (`Competition.rulesSport` en el servidor). Una competición
 * personalizada no sabe de series, sets ni veladas: de su deporte solo cuenta si un partido puede acabar
 * en empate, así que se juega como el fútbol (1X2) o como el baloncesto (quién gana).
 */
export const rulesSport = (draft: LeagueDraft): Sport | null => {
  if (draft.sport == null || draft.sport === 'OTHER') return null;
  if (!draft.custom) return draft.sport;
  return allowsDraw(draft.sport) ? 'FOOTBALL' : 'BASKETBALL';
};

const isSelectedGroupTournament = (draft: LeagueDraft, ctx: DraftContext) => {
  const competition = selectedCompetition(draft, ctx);
  return Boolean(competition && isGroupTournament(competition.groupTournament));
};

/**
 * El pichichi se puntúa con los goleadores oficiales de la competición: en cualquiera de fútbol que
 * se juegue por jornadas (se elige aparte, antes de que empiece) o en el cuadro de un torneo con
 * grupos. Ni en un superviviente, ni en unas eliminatorias sorteadas ronda a ronda, ni en una liga
 * que junta partidos de varias competiciones.
 */
export const pichichiApplies = (draft: LeagueDraft, ctx: DraftContext) =>
  !draft.custom &&
  draft.sport === 'FOOTBALL' &&
  selectedCompetition(draft, ctx) != null &&
  // De algunas ligas de América no se publican los goleadores.
  selectedCompetition(draft, ctx)?.football?.scorers !== false &&
  draft.poolFormat != null &&
  (draft.poolFormat === 'MATCH_DAY'
    ? !isMultiCompetition(draft.matches)
    : isSelectedGroupTournament(draft, ctx) && !isMatchBasedFormat(draft.poolFormat));

/** Elegir partidos: solo en una liga por jornadas sobre una competición oficial. */
export const matchSelectionApplies = (draft: LeagueDraft, ctx: DraftContext) =>
  !draft.custom &&
  draft.sport !== 'TENNIS' &&
  draft.poolFormat === 'MATCH_DAY' &&
  selectedCompetition(draft, ctx) != null;

/** UFC por veladas: se elige qué veladas entran y qué partes de su cartelera. */
export const cardSelectionApplies = (draft: LeagueDraft, ctx: DraftContext) =>
  matchSelectionApplies(draft, ctx) && isFightNights(draft, ctx);

/** Con el formato elegido, la puntuación se puede personalizar (en superviviente: puntos, vidas y empate). */
export const scoringEditable = (draft: LeagueDraft) => draft.poolFormat != null;

/** La liga puntúa jornada a jornada: su cuota se puede pagar así. */
export const playsRounds = (draft: LeagueDraft) =>
  draft.poolFormat === 'MATCH_DAY' ||
  (draft.poolFormat === 'SEASON' && draft.seasonPhases.includes('MATCHDAYS'));

export const paysByRound = (draft: LeagueDraft) =>
  draft.entryFee && draft.feeByRound && playsRounds(draft);
