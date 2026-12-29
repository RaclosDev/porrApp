import type {
  LeagueScoring,
  PoolFormat,
  SeasonPhase,
  ScoringRuleKey,
  ScoringRules,
  Sport,
  TournamentRounds,
} from '../types/api';
import { WORLD_CUP_2026_FORMAT, roundsOf, type BracketRound } from './firstKnockoutRound';
import { allowsDraw } from './matchday';

interface ScoringField {
  key: ScoringRuleKey;
  label: string;
  /** Cuándo se gana; sin ella si el nombre ya lo dice. */
  hint?: string;
  /** Puntos (por defecto), una cantidad (vidas) o un sí/no guardado como 1/0. */
  kind?: 'points' | 'count' | 'toggle';
}

interface ScoringSection {
  id: string;
  title: string;
  fields: ScoringField[];
}

const MATCHDAY: ScoringSection = {
  id: 'matches',
  title: 'Cada partido',
  fields: [
    {
      key: 'scorePrediction',
      label: 'Predecir el marcador',
      hint: 'Si no, la liga va solo a 1X2.',
      kind: 'toggle',
    },
    {
      key: 'exactScorePoints',
      label: 'Resultado exacto',
      hint: 'No se suma al signo.',
    },
    {
      key: 'correctSignPoints',
      label: 'Signo 1X2',
    },
    {
      key: 'goalDiffBonusPoints',
      label: 'Bonus por diferencia de goles',
      hint: 'Se suma al signo: 2-0 y acaba 3-1.',
    },
  ],
};

/** UFC: cada pelea suma por el ganador y, encima, por el método y el asalto. */
const FIGHTS: ScoringSection = {
  id: 'fights',
  title: 'Cada pelea',
  fields: [
    { key: 'fightWinnerPoints', label: 'Ganador' },
    {
      key: 'fightMethodPoints',
      label: 'Método',
      hint: 'Se suma al ganador.',
    },
    {
      key: 'fightRoundPoints',
      label: 'Asalto',
      hint: 'Se suma al método.',
    },
  ],
};

/** NBA y competiciones propias sin empate: se predice quién gana, sin marcador. */
const WINNER_MATCHDAY: ScoringSection = {
  id: 'matches',
  title: 'Cada partido',
  fields: [
    {
      key: 'correctSignPoints',
      label: 'Ganador acertado',
    },
  ],
};

/** NFL: se predice quién gana, pero un partido puede acabar en empate tras la prórroga. */
const NFL_MATCHDAY: ScoringSection = {
  ...WINNER_MATCHDAY,
  fields: [
    {
      ...WINNER_MATCHDAY.fields[0],
      hint: 'Si empatan, no suma nadie.',
    },
  ],
};

/** LoL: se predice quién gana cada serie y, al mejor de tres o de cinco, también su resultado. */
const LOL_MATCHDAY: ScoringSection = {
  id: 'matches',
  title: 'Cada serie',
  fields: [
    {
      key: 'correctSignPoints',
      label: 'Ganador acertado',
    },
    {
      key: 'exactScorePoints',
      label: 'Resultado de la serie',
      hint: 'En vez del ganador, en series al mejor de 3 o 5.',
    },
  ],
};

const GROUPS: ScoringSection = {
  id: 'groups',
  title: 'Fase de grupos',
  fields: [
    {
      key: 'groupQualifierPoints',
      label: 'Pasa de grupo',
      hint: 'Cada equipo que se clasifica.',
    },
    {
      key: 'groupExactPositionPoints',
      label: 'Posición exacta',
      hint: 'Se suma si aciertas su puesto.',
    },
  ],
};

const KNOCKOUTS: ScoringSection = {
  id: 'knockouts',
  title: 'Eliminatorias, por equipo acertado',
  fields: [
    { key: 'roundOf32Points', label: 'Dieciseisavos', hint: 'Cada equipo que pasa a octavos.' },
    { key: 'roundOf16Points', label: 'Octavos', hint: 'Cada equipo que pasa a cuartos.' },
    { key: 'quarterFinalPoints', label: 'Cuartos', hint: 'Cada equipo que pasa a semifinales.' },
    { key: 'semiFinalPoints', label: 'Semifinales', hint: 'Cada equipo que llega a la final.' },
  ],
};

/** Ronda del cuadro que puntúa cada regla de las eliminatorias. */
const KNOCKOUT_FIELD_ROUND: Partial<Record<ScoringRuleKey, BracketRound>> = {
  roundOf32Points: 'r32',
  roundOf16Points: 'r16',
  quarterFinalPoints: 'qf',
  semiFinalPoints: 'sf',
};

/** Reglas que solo puntúan si se juega el partido por el tercer puesto. */
const THIRD_PLACE_FIELDS: ScoringRuleKey[] = ['thirdPlacePoints', 'fourthPlacePoints'];

const PODIUM: ScoringSection = {
  id: 'podium',
  title: 'Podio',
  fields: [
    { key: 'championPoints', label: 'Campeón' },
    { key: 'runnerUpPoints', label: 'Subcampeón' },
    {
      key: 'thirdPlacePoints',
      label: 'Tercer puesto',
    },
    { key: 'fourthPlacePoints', label: 'Cuarto puesto' },
  ],
};

const TOP_SCORER: ScoringSection = {
  id: 'scorer',
  title: 'Pichichi',
  fields: [
    {
      key: 'topScorerPoints',
      label: 'Máximo goleador',
      hint: 'Si empatan, se reparten.',
    },
  ],
};

const SURVIVOR: ScoringSection = {
  id: 'survivor',
  title: 'Superviviente',
  fields: [
    {
      key: 'survivorRoundPoints',
      label: 'Jornada superada',
      hint: 'Si gana tu equipo.',
    },
    {
      key: 'survivorLives',
      label: 'Vidas',
      hint: 'Fallos antes de quedar eliminado.',
      kind: 'count',
    },
    {
      key: 'survivorDrawSurvives',
      label: 'El empate salva',
      hint: 'Un empate cuenta como superada.',
      kind: 'toggle',
    },
  ],
};

/** Superviviente de la NFL: se juega por semanas. */
const SURVIVOR_WEEKS: ScoringSection = {
  ...SURVIVOR,
  fields: SURVIVOR.fields.map((field) =>
    field.key === 'survivorRoundPoints'
      ? {
          ...field,
          label: 'Semana superada',
          hint: 'Si gana tu equipo.',
        }
      : field.key === 'survivorDrawSurvives'
        ? { ...field, hint: 'Un empate cuenta como superada.' }
        : field,
  ),
};

/** Superviviente sin empates (las series del LoL siempre las gana alguien): sin la regla del empate. */
const SURVIVOR_NO_DRAWS: ScoringSection = {
  ...SURVIVOR,
  fields: SURVIVOR.fields.filter((field) => field.key !== 'survivorDrawSurvives'),
};

const GRAND_PRIX: ScoringSection = {
  id: 'grandPrix',
  title: 'Cada Gran Premio',
  fields: [
    {
      key: 'f1ExactPositionPoints',
      label: 'Puesto exacto del podio',
      hint: 'Cada piloto en su puesto.',
    },
    {
      key: 'f1PodiumPoints',
      label: 'En el podio, otro puesto',
      hint: 'Sube al podio, pero en otro puesto.',
    },
    { key: 'f1PolePoints', label: 'Pole' },
    {
      key: 'f1FastestLapPoints',
      label: 'Vuelta rápida',
    },
  ],
};

/** Límites de las reglas que no son puntos: vidas de 1 a 10 y los sí/no como 0 o 1. */
const RANGES: Partial<Record<ScoringRuleKey, [number, number]>> = {
  survivorLives: [1, 10],
  survivorDrawSurvives: [0, 1],
  scorePrediction: [0, 1],
};

/** Temporada completa: la predicción de zonas de la clasificación. */
const SEASON_STANDINGS: ScoringSection = {
  id: 'standings',
  title: 'Clasificación',
  fields: [
    {
      key: 'standingsZonePoints',
      label: 'Equipo en su zona',
    },
  ],
};

const DRAWN_KNOCKOUTS: ScoringSection = {
  id: 'knockouts',
  title: 'Eliminatorias, por cruce acertado',
  fields: [
    {
      key: 'roundOf32Points',
      label: 'Playoff o dieciseisavos',
    },
    {
      key: 'roundOf16Points',
      label: 'Octavos',
    },
    {
      key: 'quarterFinalPoints',
      label: 'Cuartos',
    },
    {
      key: 'semiFinalPoints',
      label: 'Semifinales',
    },
    { key: 'championPoints', label: 'Final' },
  ],
};

/** Tenis: cada partido acertado vale más cuanto más avanza el torneo, y los sets suman aparte. */
const TENNIS: ScoringSection = {
  id: 'tennis',
  title: 'Cada partido, por ganador acertado',
  fields: [
    {
      key: 'roundOf16Points',
      label: 'Octavos',
      hint: 'Aciertas quién gana un partido de octavos (o de la fase de grupos de las ATP Finals y las WTA Finals).',
    },
    {
      key: 'quarterFinalPoints',
      label: 'Cuartos',
      hint: 'Aciertas quién gana un partido de cuartos.',
    },
    { key: 'semiFinalPoints', label: 'Semifinales', hint: 'Aciertas quién gana una semifinal.' },
    { key: 'championPoints', label: 'Final', hint: 'Aciertas quién gana la final: el campeón.' },
    {
      key: 'exactScorePoints',
      label: 'Extra por los sets',
      hint: 'Se suma si además aciertas el resultado en sets (3-1). No cuenta tras una retirada o un W.O.',
    },
  ],
};

const NBA_SERIES: ScoringSection = {
  id: 'nba-series',
  title: 'Playoffs NBA, por serie acertada',
  fields: [
    {
      key: 'nbaPlayInPoints',
      label: 'Play-in',
      hint: 'Cada partido del play-in en el que aciertas quién gana.',
    },
    {
      key: 'nbaFirstRoundPoints',
      label: 'Primera ronda',
      hint: 'Cada serie de primera ronda en la que aciertas quién gana.',
    },
    {
      key: 'nbaConferenceSemifinalPoints',
      label: 'Semifinales de conferencia',
      hint: 'Cada serie en la que aciertas quién gana.',
    },
    {
      key: 'nbaConferenceFinalPoints',
      label: 'Finales de conferencia',
      hint: 'Cada serie en la que aciertas quién gana.',
    },
    { key: 'nbaFinalsPoints', label: 'Finales', hint: 'Aciertas el campeón.' },
  ],
};

const NBA_EXACT: ScoringSection = {
  id: 'nba-exact',
  title: 'Extra por acertar el resultado de la serie (4-0, 4-1…)',
  fields: [
    {
      key: 'nbaFirstRoundExactPoints',
      label: 'Primera ronda',
      hint: 'Se suma al ganador si aciertas en cuántos partidos.',
    },
    {
      key: 'nbaConferenceSemifinalExactPoints',
      label: 'Semifinales de conferencia',
      hint: 'Se suma al ganador si aciertas en cuántos partidos.',
    },
    {
      key: 'nbaConferenceFinalExactPoints',
      label: 'Finales de conferencia',
      hint: 'Se suma al ganador si aciertas en cuántos partidos.',
    },
    {
      key: 'nbaFinalsExactPoints',
      label: 'Finales',
      hint: 'Se suma al campeón si aciertas en cuántos partidos.',
    },
  ],
};

/**
 * Reglas que cuentan en cada formato. Las porras de solo eliminatorias no pronostican los
 * grupos, así que sus reglas de grupo no se muestran. Una liga de fútbol por jornadas puede jugar
 * también el pichichi. En unas eliminatorias sorteadas ronda a ronda
 * (Champions, Copa del Rey) se puntúa cada cruce acertado, sin podio ni pichichi. Sin empate
 * (`winnerOnly`: NFL, NBA, competiciones propias) cada partido puntúa solo el ganador, y lo del empate de
 * la NFL solo se cuenta en la NFL. De un torneo con grupos (`tournament`) solo salen las rondas que
 * juega: sin dieciseisavos si empieza en octavos, sin tercer y cuarto puesto si no hay partido por el
 * tercero.
 */
export function scoringSections(
  format: PoolFormat | null,
  pichichi: boolean,
  knockoutDraw = false,
  nbaSeries = false,
  winnerOnly = false,
  sport: Sport | null = null,
  fights = false,
  tournament: TournamentRounds = WORLD_CUP_2026_FORMAT,
  seasonPhases: readonly SeasonPhase[] = [],
): ScoringSection[] {
  if (sport === 'TENNIS') return [TENNIS];
  // Temporada completa: las reglas de cada fase que juega, en el orden en que se juegan.
  if (format === 'SEASON') {
    return [
      ...(seasonPhases.includes('STANDINGS') ? [SEASON_STANDINGS] : []),
      ...(seasonPhases.includes('MATCHDAYS') ? [winnerOnly ? WINNER_MATCHDAY : MATCHDAY] : []),
      ...(seasonPhases.includes('KNOCKOUTS') ? [DRAWN_KNOCKOUTS] : []),
    ];
  }
  if (format === 'MATCH_DAY' && sport === 'LEAGUE_OF_LEGENDS') return [LOL_MATCHDAY];
  if (format === 'MATCH_DAY' && fights) return [FIGHTS];
  if (format === 'MATCH_DAY' && winnerOnly)
    return [sport === 'AMERICAN_FOOTBALL' ? NFL_MATCHDAY : WINNER_MATCHDAY];
  if (format === 'MATCH_DAY') return pichichi ? [MATCHDAY, TOP_SCORER] : [MATCHDAY];
  if (format === 'SURVIVOR' && sport === 'LEAGUE_OF_LEGENDS') return [SURVIVOR_NO_DRAWS];
  if (format === 'SURVIVOR' && sport === 'AMERICAN_FOOTBALL') return [SURVIVOR_WEEKS];
  if (format === 'SURVIVOR') return [SURVIVOR];
  if (format === 'GRAND_PRIX') return [GRAND_PRIX];
  if (nbaSeries) return [NBA_SERIES, NBA_EXACT];
  if (knockoutDraw) return [DRAWN_KNOCKOUTS];
  const rounds = roundsOf(tournament);
  const knockouts: ScoringSection = {
    ...KNOCKOUTS,
    fields: KNOCKOUTS.fields.filter((field) => {
      const round = KNOCKOUT_FIELD_ROUND[field.key];
      return !round || rounds.includes(round);
    }),
  };
  const podium: ScoringSection = tournament.thirdPlaceMatch
    ? PODIUM
    : {
        ...PODIUM,
        fields: PODIUM.fields.filter((field) => !THIRD_PLACE_FIELDS.includes(field.key)),
      };
  // En los Worlds del LoL solo se pronostica el cuadro: sus grupos no puntúan ni en «Cuadro completo».
  const groups = format !== 'KNOCKOUTS_ONLY' && sport !== 'LEAGUE_OF_LEGENDS' ? [GROUPS] : [];
  const sections = [...groups, ...(knockouts.fields.length > 0 ? [knockouts] : []), podium];
  return pichichi ? [...sections, TOP_SCORER] : sections;
}

/** Reglas que cuentan en una liga, según su formato, su deporte y las rondas de su torneo. */
export const leagueScoringSections = (scoring: LeagueScoring): ScoringSection[] =>
  scoringSections(
    scoring.poolFormat,
    scoring.pichichi,
    scoring.knockoutDraw,
    scoring.nbaSeries,
    !allowsDraw(scoring.sport),
    scoring.sport ?? null,
    scoring.fights,
    scoring.tournamentRounds ?? undefined,
    scoring.seasonPhases,
  );

/** Sus claves: las demás reglas son de otros deportes o formatos, y en esta liga ni se ven ni se tocan. */
export const applicableRuleKeys = (scoring: LeagueScoring): ScoringRuleKey[] =>
  leagueScoringSections(scoring).flatMap((section) => section.fields.map((field) => field.key));

/**
 * Puntuación con la que nace una liga y máximo por regla: los mismos valores que
 * `ScoringRuleSet` en el servidor. Sirven para configurarla antes de que la liga exista. Son generales,
 * no los de un torneo: en un cuadro cada ronda vale más que la anterior y el campeón es lo que más vale.
 */
export const DEFAULT_SCORING_RULES: ScoringRules = {
  groupQualifierPoints: 5,
  groupExactPositionPoints: 5,
  roundOf32Points: 10,
  roundOf16Points: 15,
  quarterFinalPoints: 20,
  semiFinalPoints: 30,
  championPoints: 50,
  runnerUpPoints: 30,
  thirdPlacePoints: 20,
  fourthPlacePoints: 10,
  topScorerPoints: 30,
  exactScorePoints: 5,
  correctSignPoints: 3,
  goalDiffBonusPoints: 1,
  scorePrediction: 1,
  survivorRoundPoints: 1,
  survivorLives: 1,
  survivorDrawSurvives: 0,
  fightWinnerPoints: 3,
  fightMethodPoints: 2,
  fightRoundPoints: 2,
  f1ExactPositionPoints: 10,
  f1PodiumPoints: 4,
  f1PolePoints: 5,
  f1FastestLapPoints: 3,
  nbaPlayInPoints: 5,
  nbaFirstRoundPoints: 10,
  nbaConferenceSemifinalPoints: 20,
  nbaConferenceFinalPoints: 30,
  nbaFinalsPoints: 50,
  nbaFirstRoundExactPoints: 5,
  nbaConferenceSemifinalExactPoints: 10,
  nbaConferenceFinalExactPoints: 15,
  nbaFinalsExactPoints: 25,
  standingsZonePoints: 2,
};
export const SCORING_MAX_POINTS = 1000;

/** Puntuación con la que nace una liga de tenis (`ScoringRuleSet.defaultTennis` en el servidor). */
const TENNIS_SCORING_RULES: ScoringRules = {
  ...DEFAULT_SCORING_RULES,
  roundOf16Points: 10,
  quarterFinalPoints: 15,
  semiFinalPoints: 20,
  championPoints: 30,
  exactScorePoints: 5,
};

/** Puntuación por defecto de una liga del deporte. */
export const defaultScoringRules = (sport: Sport | 'OTHER' | null): ScoringRules =>
  sport === 'TENNIS' ? TENNIS_SCORING_RULES : DEFAULT_SCORING_RULES;

/** Valores tal como se escriben en los campos del formulario. */
export type ScoringDraft = Record<ScoringRuleKey, string>;

export const toDraft = (rules: ScoringRules): ScoringDraft =>
  Object.fromEntries(
    Object.entries(rules).map(([key, value]) => [key, String(value)]),
  ) as ScoringDraft;

/** Mensaje de error de un campo, o null si es un entero entre 0 y `max`. */
export function scoringValueError(value: string, max: number): string | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return 'Escribe un número entero, 0 o más.';
  if (Number(trimmed) > max) return `Como máximo ${max}.`;
  return null;
}

/** Error de una regla concreta: los puntos van de 0 a `max`; las vidas y los sí/no, en su rango. */
export function scoringFieldError(key: ScoringRuleKey, value: string, max: number): string | null {
  const range = RANGES[key];
  if (!range) return scoringValueError(value, max);
  const trimmed = value.trim();
  const [min, top] = range;
  if (!/^\d+$/.test(trimmed) || Number(trimmed) < min || Number(trimmed) > top) {
    return `Entre ${min} y ${top}.`;
  }
  return null;
}

/**
 * Campos que se ven con los valores puestos: a 1X2, el resultado exacto y la diferencia de goles no cuentan.
 * Solo en el fútbol: en el tenis y el LoL no hay regla del marcador y el resultado exacto puntúa siempre.
 */
export const shownFields = (fields: ScoringSection['fields'], scorePrediction: string) =>
  scorePrediction === '0' && fields.some(({ key }) => key === 'scorePrediction')
    ? fields.filter(({ key }) => key !== 'exactScorePoints' && key !== 'goalDiffBonusPoints')
    : fields;

/**
 * Reglas del borrador de una liga, o null si algún campo a la vista no es válido. Uno a medias que ya no se
 * ve (se quitó el marcador o el pichichi) no estorba: se queda el valor guardado.
 */
export function leagueDraftToRules(
  draft: ScoringDraft,
  scoring: LeagueScoring,
): ScoringRules | null {
  const shown = new Set(
    leagueScoringSections(scoring)
      .flatMap((section) => shownFields(section.fields, draft.scorePrediction))
      .map((field) => field.key),
  );
  const saved = toDraft({ ...scoring.defaults, ...scoring.rules });
  const entries = (Object.keys(draft) as ScoringRuleKey[]).map((key) => [
    key,
    !shown.has(key) && scoringFieldError(key, draft[key], scoring.maxPoints)
      ? saved[key]
      : draft[key],
  ]);
  return draftToRules(Object.fromEntries(entries) as ScoringDraft, scoring.maxPoints);
}

/** Reglas del borrador, o null si algún campo no es válido. */
export function draftToRules(draft: ScoringDraft, max: number): ScoringRules | null {
  const entries = Object.entries(draft);
  if (entries.some(([key, value]) => scoringFieldError(key as ScoringRuleKey, value, max)))
    return null;
  return Object.fromEntries(
    entries.map(([key, value]) => [key, Number(value.trim())]),
  ) as unknown as ScoringRules;
}

export const sameRules = (a: ScoringRules, b: ScoringRules) =>
  (Object.keys(a) as ScoringRuleKey[]).every((key) => a[key] === b[key]);
