import type { CreateGroupRequest, CustomLockMode } from '../../services/api';
import type {
  CardSegment,
  Competition,
  EventSeries,
  PoolFormat,
  SeasonPhase,
  Sport,
  TennisInfo,
  TennisScope,
  TennisTour,
} from '../../types/api';
import { CARD_SEGMENTS } from '../../utils/fights';
import {
  SCORING_MAX_POINTS,
  defaultScoringRules,
  draftToRules,
  sameRules,
  toDraft,
  type ScoringDraft,
} from '../../utils/scoringRules';
import { isMatchBasedFormat } from '../../utils/poolFormat';
import { LEAGUE_NAME_MAX } from '../../utils/constants';
import { allowsDraw } from '../../utils/matchday';
import { madridLocalToInstant } from '../../utils/madridTime';
import { isGroupTournament } from '../../context/leagueKind';
import { isNbaCompetition, isNbaRegularSeason } from '../../utils/nbaPlayoffs';
import {
  BRACKET_LOCK_MODES,
  DRAWN_KNOCKOUT_LOCK_MODES,
  FIGHT_NIGHT_LOCK_MODES,
  LOCK_UNIT_MINUTES,
  matchdayLockModes,
  seasonLockModes,
  MAX_LOCK_OFFSET_MINUTES,
  SERIES_LOCK_MODES,
  SINGLE_LOCK_MODES,
  type LockModeOption,
  type LockUnit,
} from '../groups/custom/lockModes';
import {
  ALL_MATCHES,
  isMultiCompetition,
  selectionError,
  toRequest,
  type PickMode,
  type SelectionValue,
} from '../matchSelection/matchSelection';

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

/** Deporte elegido: uno con competiciones oficiales u «otro», que solo admite una personalizada. */
export type SportChoice = Sport | 'OTHER';

export const SPORT_LABELS: Record<SportChoice, string> = {
  FOOTBALL: 'Fútbol',
  LEAGUE_OF_LEGENDS: 'League of Legends',
  FORMULA_1: 'Fórmula 1',
  BASKETBALL: 'Baloncesto',
  AMERICAN_FOOTBALL: 'Fútbol americano',
  TENNIS: 'Tenis',
  MMA: 'UFC',
  OTHER: 'Otro deporte',
};

/** Las competiciones guardadas antes de que el servidor mandara el deporte son de fútbol. */
export const competitionSport = (competition: Pick<Competition, 'sport' | 'externalId'>): Sport =>
  competition.sport ??
  (competition.externalId?.startsWith('lol.')
    ? 'LEAGUE_OF_LEGENDS'
    : competition.externalId?.startsWith('mma.')
      ? 'MMA'
      : competition.externalId === 'f1'
        ? 'FORMULA_1'
        : isNbaCompetition(competition.externalId) || isNbaRegularSeason(competition.externalId)
          ? 'BASKETBALL'
          : competition.externalId === 'nfl'
            ? 'AMERICAN_FOOTBALL'
            : competition.externalId?.startsWith('tennis.')
              ? 'TENNIS'
              : 'FOOTBALL');

/** Cuadro de un torneo de tenis que entra en la liga. */
export type TennisDraw = 'MEN' | 'WOMEN' | 'BOTH';

/** UFC: qué veladas sigue una liga con todas (sin serie, todas). */
export const EVENT_SERIES_LABELS: Record<EventSeries, string> = {
  NUMBERED: 'Numeradas y especiales',
  FIGHT_NIGHT: 'Solo las Fight Night',
};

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

const TENNIS_TOUR: Record<TennisDraw, TennisTour> = {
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
const tennisCompetition = (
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

/** Competiciones en las que aún se puede crear una liga: las terminadas no se ofrecen. */
const openCompetitions = (ctx: DraftContext) => ctx.competitions.filter((item) => !item.finished);

/** Deportes con competiciones oficiales abiertas, en el orden en que llegan, y «otro» al final. */
export function sportChoices(ctx: DraftContext): SportChoice[] {
  const sports = [...new Set(openCompetitions(ctx).map(competitionSport))];
  return [...sports, 'OTHER'];
}

/** Por qué no se puede crear una liga sobre esta competición, o null si se puede. */
export const competitionUnavailableReason = (competition: Competition) =>
  competition.finished ? 'Ya ha terminado.' : null;

export const competitionsOfSport = (ctx: DraftContext, sport: SportChoice | null) =>
  openCompetitions(ctx).filter((item) => competitionSport(item) === sport);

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
  name: string;
  rules: string;
  /** Imagen ya recortada, como data URL; se sube al crear la liga. */
  image: string | null;
  /** Clave de idempotencia del envío en curso: un reintento devuelve la misma liga. */
  creationKey: string | null;
}

export const emptyDraft = (): LeagueDraft => ({
  sport: null,
  competitionId: null,
  custom: false,
  customName: '',
  poolFormat: null,
  seasonPhases: [],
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
  name: '',
  rules: '',
  image: null,
  creationKey: null,
});

/** Competiciones disponibles; la elegida se busca aquí. */
export interface DraftContext {
  competitions: Competition[];
}

export const selectedCompetition = (draft: LeagueDraft, ctx: DraftContext) =>
  draft.custom || draft.competitionId == null
    ? null
    : (ctx.competitions.find((item) => item.id === draft.competitionId) ?? null);

const hasCompetition = (draft: LeagueDraft, ctx: DraftContext) =>
  draft.custom || selectedCompetition(draft, ctx) != null;

const POOL_FORMAT_ORDER: PoolFormat[] = [
  'MATCH_DAY',
  'SURVIVOR',
  'FULL_BRACKET',
  'KNOCKOUTS_ONLY',
  'SEASON',
  'GRAND_PRIX',
];

/**
 * Si el deporte admite una competición personalizada. La Fórmula 1 no: se predice sobre los pilotos y
 * los Grandes Premios que llegan de ESPN, y no hay forma de añadirlos a mano.
 */
export const allowsCustomCompetition = (sport: SportChoice | null) => sport !== 'FORMULA_1';

/** Modos que se ofrecen para el deporte elegido: la Fórmula 1 solo se juega por Grandes Premios. */
export const formatsForSport = (sport: SportChoice | null): PoolFormat[] =>
  sport === 'FORMULA_1'
    ? ['GRAND_PRIX']
    : POOL_FORMAT_ORDER.filter((format) => format !== 'GRAND_PRIX');

/** Cómo se juega cada formato, contado a quien aún no lo conoce. */
const FORMAT_COPY: Record<PoolFormat, { title: string; text: string }> = {
  MATCH_DAY: {
    title: 'Por jornadas',
    text: 'Predices el 1X2 de cada partido, jornada a jornada.',
  },
  SURVIVOR: {
    title: 'Superviviente',
    text: 'Cada jornada eliges un equipo que gane, sin repetir. Si no gana, quedas fuera.',
  },
  FULL_BRACKET: {
    title: 'Cuadro completo',
    text: 'Antes de empezar rellenas los grupos y el cuadro hasta el campeón.',
  },
  KNOCKOUTS_ONLY: {
    title: 'Solo eliminatorias',
    text: 'Rellenas el cuadro desde la primera eliminatoria hasta la final.',
  },
  GRAND_PRIX: {
    title: 'Gran Premio a Gran Premio',
    text: 'En cada carrera predices el podio, la pole y la vuelta rápida.',
  },
  SEASON: {
    title: 'Temporada completa',
    text: 'La clasificación, las jornadas y las eliminatorias en una sola porra.',
  },
};

/** Fases de una temporada completa en el orden en que se juegan, contadas a quien crea la liga. */
export const SEASON_PHASE_COPY: Record<SeasonPhase, { title: string; text: string }> = {
  STANDINGS: {
    title: 'Clasificación',
    text: 'En qué zona de la tabla acaba cada equipo.',
  },
  MATCHDAYS: {
    title: 'Jornadas',
    text: 'El 1X2 de cada partido.',
  },
  KNOCKOUTS: {
    title: 'Eliminatorias',
    text: 'Quién pasa cada cruce.',
  },
};

const SEASON_PHASE_ORDER: SeasonPhase[] = ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'];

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
const seasonPhasesAvailable = (draft: LeagueDraft, ctx: DraftContext, now?: number) =>
  SEASON_PHASE_ORDER.filter((phase) => !seasonPhaseUnavailableReason(phase, draft, ctx, now));

/** Un torneo de tenis se juega partido a partido, desde octavos. */
const TENNIS_COPY = {
  title: 'Partido a partido',
  text: 'Desde octavos eliges quién gana cada partido y, si quieres, en cuántos sets.',
};

/** Solo eliminatorias en una competición que las sortea ronda a ronda (Champions, Copa del Rey…). */
const KNOCKOUT_DRAW_COPY = {
  title: 'Solo eliminatorias',
  text: 'Tras cada sorteo eliges quién pasa cada eliminatoria, hasta el campeón.',
};

/** Por veladas (la UFC): en cada velada se predice cada pelea. */
const FIGHT_NIGHTS_COPY = {
  title: 'Por veladas',
  text: 'Predices quién gana cada pelea y, si quieres, cómo acaba y en qué asalto.',
};

/** La competición elegida se juega por veladas (la UFC), no por jornadas. */
export const isFightNights = (draft: LeagueDraft, ctx: DraftContext) =>
  selectedCompetition(draft, ctx)?.formatType === 'EVENTS';

/** Playoffs de la NBA: series del play-in a las Finales. */
const NBA_PLAYOFFS_COPY = {
  title: 'Playoffs',
  text: 'Eliges quién gana cada serie, del play-in a las Finales, y en cuántos partidos.',
};

/** La competición elegida son los playoffs de la NBA. */
export const isNbaDraft = (draft: LeagueDraft, ctx: DraftContext) =>
  isNbaCompetition(selectedCompetition(draft, ctx)?.externalId);

/** Las eliminatorias de la competición elegida se sortean ronda a ronda. */
export const isKnockoutDraw = (draft: LeagueDraft, ctx: DraftContext) =>
  Boolean(selectedCompetition(draft, ctx)?.knockoutDraw);

/** Por jornadas y superviviente en la NFL: semana a semana y sin empate. */
const NFL_FORMAT_COPY: Partial<Record<PoolFormat, { title: string; text: string }>> = {
  MATCH_DAY: {
    title: 'Por semanas',
    text: 'Predices quién gana cada partido, semana a semana hasta la Super Bowl.',
  },
  SURVIVOR: {
    title: 'Superviviente',
    text: 'Cada semana eliges un equipo que gane, sin repetir. Si pierde, quedas fuera.',
  },
};

/** Por semanas y superviviente en la temporada regular de la NBA: sin empate, con la Copa NBA dentro. */
const NBA_SEASON_FORMAT_COPY: Partial<Record<PoolFormat, { title: string; text: string }>> = {
  MATCH_DAY: {
    title: 'Por semanas',
    text: 'Predices quién gana cada partido, semana a semana, Copa NBA incluida.',
  },
  SURVIVOR: {
    title: 'Superviviente',
    text: 'Cada semana eliges un equipo que gane, sin repetir. Si pierde, quedas fuera.',
  },
};

/** Por jornadas y superviviente en el LoL: series sin empate, al mejor de 1, 3 o 5 partidas. */
const LOL_FORMAT_COPY: Partial<Record<PoolFormat, { title: string; text: string }>> = {
  MATCH_DAY: {
    title: 'Por jornadas',
    text: 'Predices quién gana cada serie y, si quieres, el resultado.',
  },
  SURVIVOR: {
    title: 'Superviviente',
    text: 'Cada jornada eliges un equipo que gane su serie, sin repetir. Si pierde, quedas fuera.',
  },
};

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

/** Por jornadas en una competición propia sin empate: se elige quién gana, sin series ni semanas. */
const CUSTOM_WINNER_COPY = {
  title: 'Por jornadas',
  text: 'Predices quién gana cada partido, jornada a jornada.',
};

/** Cómo se juega un formato con la competición elegida. */
export function formatCopy(format: PoolFormat, draft: LeagueDraft, ctx: DraftContext) {
  // Una competición propia se explica igual en cualquier deporte: solo cambia si hay empate.
  if (draft.custom) {
    return format === 'MATCH_DAY' && !allowsDraw(rulesSport(draft))
      ? CUSTOM_WINNER_COPY
      : FORMAT_COPY[format];
  }
  if (format === 'MATCH_DAY' && isFightNights(draft, ctx)) return FIGHT_NIGHTS_COPY;
  if (draft.sport === 'TENNIS' && format === 'MATCH_DAY') return TENNIS_COPY;
  if (format === 'KNOCKOUTS_ONLY' && isNbaDraft(draft, ctx)) return NBA_PLAYOFFS_COPY;
  if (format === 'KNOCKOUTS_ONLY' && isKnockoutDraw(draft, ctx)) return KNOCKOUT_DRAW_COPY;
  if (
    isNbaRegularSeason(selectedCompetition(draft, ctx)?.externalId) &&
    NBA_SEASON_FORMAT_COPY[format]
  ) {
    return NBA_SEASON_FORMAT_COPY[format];
  }
  return (
    (draft.sport === 'AMERICAN_FOOTBALL' && NFL_FORMAT_COPY[format]) ||
    (draft.sport === 'LEAGUE_OF_LEGENDS' && LOL_FORMAT_COPY[format]) ||
    FORMAT_COPY[format]
  );
}

/**
 * Por qué un formato no se puede elegir con esta competición. `hidden`: no encaja nunca con ella (la
 * UFC con cuadro, la Liga con cuadro…) y ni se ofrece; si no, se ve desactivado con el motivo.
 */
function formatBlock(
  format: PoolFormat,
  draft: LeagueDraft,
  ctx: DraftContext,
): { reason: string; hidden: boolean } | null {
  const hide = (reason: string) => ({ reason, hidden: true });
  if (draft.sport === 'TENNIS' && format !== 'MATCH_DAY') {
    return hide('En tenis se predice partido a partido.');
  }
  if (format === 'SURVIVOR' && draft.custom) {
    // Sin resultados automáticos no se sabría quién cae.
    return { reason: 'Solo con una competición oficial.', hidden: false };
  }
  const competition = selectedCompetition(draft, ctx);
  if (competition?.formatType === 'EVENTS' && format !== 'MATCH_DAY') {
    return hide('La UFC se juega velada a velada.');
  }
  const formulaOne = competition?.formatType === 'RACE';
  if (format === 'GRAND_PRIX' && !formulaOne) return hide('Solo para la Fórmula 1.');
  // Temporada completa: solo las competiciones oficiales con tabla y eliminatorias que la admiten.
  if (format === 'SEASON' && (draft.custom || !competition?.seasonPool)) {
    return hide('Solo en competiciones con tabla y eliminatorias.');
  }
  if (format === 'SEASON') return null;
  if (format !== 'GRAND_PRIX' && formulaOne) {
    return hide('La Fórmula 1 se juega Gran Premio a Gran Premio.');
  }
  if (format !== 'KNOCKOUTS_ONLY' && isNbaCompetition(competition?.externalId)) {
    return hide('Los playoffs de la NBA se juegan serie a serie.');
  }
  if (!isMatchBasedFormat(format) && isNbaRegularSeason(competition?.externalId)) {
    return hide('La temporada regular se juega partido a partido: el cuadro es NBA · Playoffs.');
  }
  const closesAt = competition?.bracketClosesAt?.[format];
  if (closesAt && Date.parse(closesAt) <= Date.now()) {
    return {
      reason:
        format === 'KNOCKOUTS_ONLY'
          ? 'Las eliminatorias ya han empezado.'
          : 'La competición ya ha empezado.',
      hidden: false,
    };
  }
  if (format === 'FULL_BRACKET' && competition?.knockoutDraw) {
    return hide('Los cruces se sortean ronda a ronda.');
  }
  if (
    format === 'FULL_BRACKET' &&
    competition?.formatType === 'TOURNAMENT' &&
    competition.groupStage === false
  ) {
    return hide('Este torneo no tiene fase de grupos.');
  }
  if (!isMatchBasedFormat(format) && competition?.externalId === 'nfl') {
    return hide('Los playoffs ya entran en Por semanas, hasta la Super Bowl.');
  }
  if (
    !isMatchBasedFormat(format) &&
    competition?.formatType === 'LEAGUE' &&
    !competition.knockoutDraw
  ) {
    return hide('Esta competición se juega por jornadas: no tiene cuadro.');
  }
  return null;
}

/** Por qué un formato no se puede elegir con esta competición, o null si se puede. */
export const formatUnavailableReason = (
  format: PoolFormat,
  draft: LeagueDraft,
  ctx: DraftContext,
): string | null => formatBlock(format, draft, ctx)?.reason ?? null;

/** Modos que se ofrecen con lo elegido: los que nunca encajan con la competición no salen. */
export const formatsOffered = (draft: LeagueDraft, ctx: DraftContext): PoolFormat[] =>
  formatsForSport(draft.sport).filter((format) => !formatBlock(format, draft, ctx)?.hidden);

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
    );
  if (isNbaDraft(draft, ctx)) return SERIES_LOCK_MODES;
  if (isKnockoutDraw(draft, ctx)) return DRAWN_KNOCKOUT_LOCK_MODES;
  return allowsProgressiveLock(draft, ctx) ? BRACKET_LOCK_MODES : SINGLE_LOCK_MODES;
}

/**
 * Cierre propuesto. En un cuadro con rondas, por rondas: nunca falla aunque la competición ya haya
 * empezado. Sin rondas, al empezar el primer partido.
 */
function defaultLockMode(draft: LeagueDraft, ctx: DraftContext): CustomLockMode | null {
  const modes = lockModesFor(draft, ctx);
  if (modes.length === 0) return null;
  if (draft.poolFormat === 'MATCH_DAY' && isFightNights(draft, ctx)) return 'PER_ROUND';
  if (isMatchBasedFormat(draft.poolFormat) || isNbaDraft(draft, ctx)) return 'PER_MATCH';
  return modes.some((item) => item.value === 'PER_ROUND') ? 'PER_ROUND' : 'FIRST_MATCH';
}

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

/**
 * Tenis: la competición del cuadro elegido. Con los dos cuadros, la masculina es la principal y la
 * femenina entra como segunda competición de la liga.
 */
function normalizeTennis(next: LeagueDraft, ctx: DraftContext) {
  // Una competición propia no sabe de rondas ni de sets: se juega como «Otro deporte», no como tenis.
  next.custom = false;
  if (next.tennisScope) {
    // Varios torneos: la principal es el próximo cuadro del alcance (el masculino si son los dos).
    const choices = tennisScopeDrawChoices(ctx, next.tennisScope);
    if (!choices.includes(next.tennisDraw)) next.tennisDraw = choices[0];
    const primary = tennisScopeCompetitions(
      ctx,
      next.tennisScope,
      next.tennisDraw === 'WOMEN' ? 'WOMEN' : 'MEN',
    )[0];
    next.competitionId = primary?.id ?? null;
    next.poolFormat = 'MATCH_DAY';
    return;
  }
  const tennis = ctx.competitions.find((item) => item.id === next.competitionId)?.tennis;
  if (!tennis) return;
  const choices = tennisDrawChoices(ctx, tennis.tournamentId);
  if (!choices.includes(next.tennisDraw)) next.tennisDraw = choices[0];
  const wanted = tennisCompetition(
    ctx,
    tennis.tournamentId,
    next.tennisDraw === 'WOMEN' ? 'WOMEN' : 'MEN',
  );
  next.competitionId = wanted?.id ?? null;
  // En tenis no hay otro modo de juego: queda elegido.
  next.poolFormat = 'MATCH_DAY';
}

/** Con el formato elegido, la puntuación se puede personalizar (en superviviente: puntos, vidas y empate). */
export const scoringEditable = (draft: LeagueDraft) => draft.poolFormat != null;

/**
 * Deja coherente lo que depende de elecciones anteriores: al cambiar de deporte, de competición o de
 * formato se quitan la competición, el formato, el cierre o el pichichi que ya no aplican.
 */
export function normalizeDraft(draft: LeagueDraft, ctx: DraftContext): LeagueDraft {
  const next = { ...draft };
  const chosen =
    next.competitionId == null
      ? null
      : ctx.competitions.find((item) => item.id === next.competitionId);
  // Un borrador de antes de existir este paso: el deporte es el de su competición.
  if (next.sport == null && chosen) next.sport = competitionSport(chosen);
  // Sin competiciones oficiales del deporte, solo cabe una personalizada.
  if (next.sport === 'OTHER') next.custom = true;
  if (chosen && (competitionSport(chosen) !== next.sport || (chosen.finished && !next.tennisScope)))
    next.competitionId = null;
  if (next.sport !== 'TENNIS') next.tennisScope = null;
  if (!allowsCustomCompetition(next.sport)) next.custom = false;
  if (next.custom) next.competitionId = null;
  if (next.sport === 'TENNIS') normalizeTennis(next, ctx);
  if (next.poolFormat && formatUnavailableReason(next.poolFormat, next, ctx))
    next.poolFormat = null;
  // Con la competición elegida, el primer modo que admite (el habitual) queda marcado: quien
  // quiera otro lo cambia, y nadie se topa con «Elige un modo de juego» al pulsar Siguiente.
  if (next.poolFormat == null && (next.competitionId != null || next.custom))
    next.poolFormat =
      formatsOffered(next, ctx).find((format) => !formatUnavailableReason(format, next, ctx)) ??
      null;
  // Temporada completa: se quitan las fases que ya no se pueden jugar y, sin ninguna, se marcan todas las
  // que se pueden.
  if (next.poolFormat === 'SEASON') {
    const available = seasonPhasesAvailable(next, ctx);
    const kept = next.seasonPhases.filter((phase) => available.includes(phase));
    next.seasonPhases = kept.length ? kept : available;
  } else if (next.seasonPhases.length) next.seasonPhases = [];
  const modes = lockModesFor(next, ctx);
  if (!modes.some((item) => item.value === next.lockMode))
    next.lockMode = defaultLockMode(next, ctx);
  if (!pichichiApplies(next, ctx)) next.pichichi = false;
  // Los partidos elegidos son de una competición: al cambiarla (o el formato) entran todos.
  if (!matchSelectionApplies(next, ctx)) {
    if (next.matches.mode !== 'ALL') next.matches = ALL_MATCHES;
    next.matchesCompetitionId = null;
  } else if (next.matchesCompetitionId !== next.competitionId) {
    next.matches = ALL_MATCHES;
    next.matchesCompetitionId = next.competitionId;
  }
  // La serie solo cuenta en una liga de la UFC con todas las veladas.
  if (!matchSelectionApplies(next, ctx) || !isFightNights(next, ctx) || next.matches.mode !== 'ALL')
    next.eventSeries = null;
  // Las partes de la cartelera solo cuentan en la UFC; en otra competición, la velada completa.
  if (
    (!matchSelectionApplies(next, ctx) || !isFightNights(next, ctx)) &&
    next.cardSegments.length !== CARD_SEGMENTS.length
  )
    next.cardSegments = [...CARD_SEGMENTS];
  if (!scoringEditable(next)) next.customScoring = false;
  // Sin personalizar, la puntuación es la del deporte (la del tenis no es la del fútbol).
  if (!next.customScoring) {
    const defaults = toDraft(defaultScoringRules(next.sport));
    if (JSON.stringify(defaults) !== JSON.stringify(next.scoring)) next.scoring = defaults;
  }
  return next;
}

export const lockOffsetMinutes = (draft: LeagueDraft) =>
  Number(draft.lockAmount.trim()) * LOCK_UNIT_MINUTES[draft.lockUnit];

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
  name: 'cl-name',
  rules: 'cl-rules',
};

const FIRST_MATCH_FORMAT = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Madrid',
});

export const errorId = (fieldId: string) => `${fieldId}-error`;

export function validateStep(
  step: LeagueStepId,
  draft: LeagueDraft,
  ctx: DraftContext,
  now: Date = new Date(),
): StepErrors {
  const errors: StepErrors = {};
  if (step === 'sport' && !draft.sport) errors.sport = 'Elige un deporte.';
  if (step === 'competition') {
    if (!hasCompetition(draft, ctx)) errors.competition = 'Elige una competición.';
    else if (draft.custom && !draft.customName.trim())
      errors.customName = 'Ponle nombre a tu competición.';
    else if (draft.custom && draft.customName.trim().length > CUSTOM_NAME_MAX)
      errors.customName = `Como máximo ${CUSTOM_NAME_MAX} caracteres.`;
  }
  if (step === 'format' && !draft.poolFormat) {
    errors.poolFormat = 'Elige un modo de juego.';
  } else if (step === 'format' && draft.poolFormat === 'SEASON') {
    if (
      !draft.seasonPhases.some((phase) =>
        seasonPhasesAvailable(draft, ctx, now.getTime()).includes(phase),
      )
    )
      errors.seasonPhases = 'Marca al menos una fase.';
  } else if (step === 'format' && matchSelectionApplies(draft, ctx)) {
    const problem =
      isFightNights(draft, ctx) && draft.matches.mode !== 'ALL' && !draft.matches.included.length
        ? 'Elige una velada.'
        : selectionError(draft.matches);
    if (problem) errors.matches = problem;
    if (isFightNights(draft, ctx) && !draft.cardSegments.length)
      errors.cardSegments = 'Marca al menos una parte de la cartelera.';
  }
  if (step === 'rules') {
    if (draft.lockMode === 'FIXED_DATE') {
      // La fecha es hora de Madrid, la que usa el servidor, no la del navegador de quien crea la liga.
      const closesAt = madridLocalToInstant(draft.lockDate);
      if (!draft.lockDate) errors.lockDate = 'Elige la fecha y la hora de cierre.';
      else if (Number.isNaN(closesAt) || closesAt <= now.getTime())
        errors.lockDate = 'La fecha de cierre tiene que ser futura.';
      else {
        // Cerrar después del primer cruce dejaría rellenar el cuadro sabiendo ya resultados.
        const firstMatch = draft.poolFormat
          ? selectedCompetition(draft, ctx)?.bracketClosesAt?.[draft.poolFormat]
          : undefined;
        if (firstMatch && closesAt > Date.parse(firstMatch))
          errors.lockDate = `Tiene que ser antes del primer cruce (${FIRST_MATCH_FORMAT.format(new Date(firstMatch))}).`;
      }
    } else if (draft.lockMode) {
      const amount = draft.lockAmount.trim();
      if (!/^\d+$/.test(amount)) errors.lockAmount = 'Escribe un número entero, 0 o más.';
      else if (lockOffsetMinutes(draft) > MAX_LOCK_OFFSET_MINUTES)
        errors.lockAmount = 'El margen máximo es de 30 días.';
    }
    if (draft.customScoring && !draftToRules(draft.scoring, SCORING_MAX_POINTS)) {
      errors.scoring = 'Revisa la puntuación: hay valores no válidos.';
    }
  }
  if (step === 'identity') {
    if (!draft.name.trim()) errors.name = 'Ponle nombre a la liga.';
    else if (draft.name.trim().length > NAME_MAX)
      errors.name = `Como máximo ${NAME_MAX} caracteres.`;
    if (draft.rules.length > RULES_MAX) errors.rules = `Como máximo ${RULES_MAX} caracteres.`;
  }
  return errors;
}

/** Primer paso con algo pendiente; el resumen si todo está listo. */
export function firstIncompleteStep(draft: LeagueDraft, ctx: DraftContext, now?: Date): number {
  const index = LEAGUE_STEPS.findIndex(
    (step) => Object.keys(validateStep(step.id, draft, ctx, now)).length > 0,
  );
  return index === -1 ? LEAGUE_STEPS.length - 1 : index;
}

/** Puntuación que se envía: solo si se ha personalizado y difiere de la de por defecto. */
export function customScoringRules(draft: LeagueDraft) {
  if (!draft.customScoring || !scoringEditable(draft)) return undefined;
  const rules = draftToRules(draft.scoring, SCORING_MAX_POINTS);
  return rules && !sameRules(rules, defaultScoringRules(draft.sport)) ? rules : undefined;
}

/** Petición de creación; da por hecho que todos los pasos son válidos. */
export function buildCreateRequest(draft: LeagueDraft, ctx: DraftContext): CreateGroupRequest {
  const competition = selectedCompetition(draft, ctx);
  const rules = draft.rules.trim();
  const request: CreateGroupRequest = {
    name: draft.name.trim(),
    competitionId: draft.custom ? null : (competition?.id ?? null),
    poolFormat: draft.poolFormat ?? 'MATCH_DAY',
    pichichi: pichichiApplies(draft, ctx) && draft.pichichi,
  };
  if (draft.custom) {
    request.customCompetitionName = draft.customName.trim();
    // El deporte decide si se puede predecir el empate; «Otro deporte» se juega con empate.
    if (draft.sport && draft.sport !== 'OTHER') request.customSport = draft.sport;
  }
  if (rules) request.rules = rules;
  if (draft.entryFee) request.entryFee = true;
  // UFC: sin las tres partes de la cartelera, las elegidas (en el orden de la velada).
  const cardSegments =
    matchSelectionApplies(draft, ctx) &&
    isFightNights(draft, ctx) &&
    draft.cardSegments.length < CARD_SEGMENTS.length
      ? CARD_SEGMENTS.filter((segment) => draft.cardSegments.includes(segment))
      : null;
  if (matchSelectionApplies(draft, ctx) && draft.matches.mode !== 'ALL') {
    request.matchSelection = toRequest(draft.matches);
    if (cardSegments) request.matchSelection.cardSegments = cardSegments;
  } else if (
    matchSelectionApplies(draft, ctx) &&
    isFightNights(draft, ctx) &&
    (draft.eventSeries || cardSegments)
  ) {
    request.matchSelection = { mode: 'ALL' };
    if (draft.eventSeries) request.matchSelection.eventSeries = draft.eventSeries;
    if (cardSegments) request.matchSelection.cardSegments = cardSegments;
  }
  const women =
    competition?.tennis && draft.tennisDraw === 'BOTH' && !draft.tennisScope
      ? tennisCompetition(ctx, competition.tennis.tournamentId, 'WOMEN')
      : undefined;
  if (competition && women) {
    request.matchSelection = { mode: 'ALL', competitionIds: [competition.id, women.id] };
  }
  if (competition?.tennis && draft.tennisScope) {
    request.matchSelection = {
      mode: 'ALL',
      tennisScope: draft.tennisScope,
      tennisTour: TENNIS_TOUR[draft.tennisDraw],
    };
  }
  if (draft.poolFormat === 'SEASON') {
    request.seasonPhases = SEASON_PHASE_ORDER.filter((phase) => draft.seasonPhases.includes(phase));
  }
  const scoring = customScoringRules(draft);
  if (scoring) request.scoring = scoring;
  if (draft.lockMode) {
    request.lockMode = draft.lockMode;
    if (draft.lockMode === 'FIXED_DATE') request.lockDate = draft.lockDate;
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

const STORAGE_KEY = 'createLeagueDraft';

/** Borrador guardado en el dispositivo; uno roto o de otra versión cuenta como vacío. */
export function readStoredDraft(): LeagueDraft {
  const base = emptyDraft();
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object') return base;
    const stored = parsed as Partial<Record<keyof LeagueDraft, unknown>>;
    const pick = <K extends keyof LeagueDraft>(key: K, valid: (value: unknown) => boolean) =>
      valid(stored[key]) ? (stored[key] as LeagueDraft[K]) : base[key];
    const isString = (value: unknown) => typeof value === 'string';
    const isBool = (value: unknown) => typeof value === 'boolean';
    const isIds = (value: unknown) =>
      Array.isArray(value) && value.every((item) => typeof item === 'number');
    const storedMatches = stored.matches as Partial<SelectionValue> | undefined;
    const matches: SelectionValue =
      storedMatches &&
      ['ALL', 'TEAMS', 'PICK'].includes(storedMatches.mode as PickMode) &&
      isIds(storedMatches.teamIds) &&
      isIds(storedMatches.included) &&
      isIds(storedMatches.excluded)
        ? {
            ...(storedMatches as SelectionValue),
            // Un borrador de antes de poder juntar competiciones: solo la principal.
            competitionIds: isIds(storedMatches.competitionIds)
              ? (storedMatches.competitionIds as number[])
              : [],
          }
        : base.matches;
    const scoring =
      stored.scoring && typeof stored.scoring === 'object'
        ? { ...base.scoring, ...(stored.scoring as ScoringDraft) }
        : base.scoring;
    return {
      sport: pick('sport', (value) =>
        [
          'FOOTBALL',
          'LEAGUE_OF_LEGENDS',
          'FORMULA_1',
          'BASKETBALL',
          'AMERICAN_FOOTBALL',
          'TENNIS',
          'MMA',
          'OTHER',
        ].includes(value as string),
      ),
      competitionId: pick('competitionId', (value) => typeof value === 'number'),
      custom: pick('custom', isBool),
      customName: pick('customName', isString),
      poolFormat: pick('poolFormat', (value) => POOL_FORMAT_ORDER.includes(value as PoolFormat)),
      seasonPhases: pick(
        'seasonPhases',
        (value) =>
          Array.isArray(value) &&
          value.every((item) => SEASON_PHASE_ORDER.includes(item as SeasonPhase)),
      ),
      lockMode: pick('lockMode', isString),
      lockAmount: pick('lockAmount', isString),
      lockUnit: pick(
        'lockUnit',
        (value) => value === 'minutes' || value === 'hours' || value === 'days',
      ),
      lockDate: pick('lockDate', isString),
      customScoring: pick('customScoring', isBool),
      scoring,
      pichichi: pick('pichichi', isBool),
      matches,
      matchesCompetitionId: pick('matchesCompetitionId', (value) => typeof value === 'number'),
      tennisDraw: pick('tennisDraw', (value) => ['MEN', 'WOMEN', 'BOTH'].includes(value as string)),
      tennisScope: pick('tennisScope', (value) =>
        ['ALL', 'GRAND_SLAMS', 'MASTERS_1000'].includes(value as string),
      ),
      eventSeries: pick('eventSeries', (value) =>
        ['NUMBERED', 'FIGHT_NIGHT'].includes(value as string),
      ),
      cardSegments: pick(
        'cardSegments',
        (value) =>
          Array.isArray(value) &&
          value.every((item) => CARD_SEGMENTS.includes(item as CardSegment)),
      ),
      entryFee: pick('entryFee', isBool),
      name: pick('name', isString),
      rules: pick('rules', isString),
      image: pick('image', (value) => typeof value === 'string' && value.startsWith('data:image/')),
      creationKey: pick('creationKey', isString),
    };
  } catch {
    return base;
  }
}

export function storeDraft(draft: LeagueDraft) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Sin espacio (una imagen grande): se guarda el resto y la imagen se vuelve a elegir.
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...draft, image: null }));
    } catch {
      /* sin almacenamiento: el borrador vive solo en memoria */
    }
  }
}

export function clearStoredDraft() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
