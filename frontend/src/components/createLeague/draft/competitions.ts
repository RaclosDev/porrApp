import type { Competition, EventSeries, Sport } from '../../../types/api';
import { isNbaCompetition, isNbaRegularSeason } from '../../../utils/nbaPlayoffs';

/** Competiciones disponibles; la elegida se busca aquí. */
export interface DraftContext {
  competitions: Competition[];
}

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

/** UFC: qué veladas sigue una liga con todas (sin serie, todas). */
export const EVENT_SERIES_LABELS: Record<EventSeries, string> = {
  NUMBERED: 'Numeradas y especiales',
  FIGHT_NIGHT: 'Solo las Fight Night',
};

/** Deporte de una competición por su id externo; sin ninguno conocido, fútbol. */
function sportOfExternalId(externalId: string | null | undefined): Sport {
  if (externalId === 'f1') return 'FORMULA_1';
  if (externalId === 'nfl') return 'AMERICAN_FOOTBALL';
  if (externalId?.startsWith('lol.')) return 'LEAGUE_OF_LEGENDS';
  if (externalId?.startsWith('mma.')) return 'MMA';
  if (externalId?.startsWith('tennis.')) return 'TENNIS';
  if (isNbaCompetition(externalId) || isNbaRegularSeason(externalId)) return 'BASKETBALL';
  return 'FOOTBALL';
}

/** El deporte lo manda el servidor; las competiciones guardadas de antes no lo traen. */
export const competitionSport = (competition: Pick<Competition, 'sport' | 'externalId'>): Sport =>
  competition.sport ?? sportOfExternalId(competition.externalId);

/**
 * Si el deporte admite una competición personalizada. La Fórmula 1 no: se predice sobre los pilotos y
 * los Grandes Premios que llegan de ESPN, y no hay forma de añadirlos a mano.
 */
export const allowsCustomCompetition = (sport: SportChoice | null) => sport !== 'FORMULA_1';

/** Competiciones en las que aún se puede crear una liga: las terminadas no se ofrecen. */
const openCompetitions = (ctx: DraftContext) => ctx.competitions.filter((item) => !item.finished);

/** Deportes con competiciones oficiales abiertas, en el orden en que llegan, y «otro» al final. */
export function sportChoices(ctx: DraftContext): SportChoice[] {
  const sports = [...new Set(openCompetitions(ctx).map(competitionSport))];
  // El fútbol, primero: es lo que crea casi todo el mundo.
  const football = sports.filter((sport) => sport === 'FOOTBALL');
  return [...football, ...sports.filter((sport) => sport !== 'FOOTBALL'), 'OTHER'];
}

/** Por qué no se puede crear una liga sobre esta competición, o null si se puede. */
export const competitionUnavailableReason = (competition: Competition) =>
  competition.finished ? 'Ahora no tiene partidos.' : null;

export const competitionsOfSport = (ctx: DraftContext, sport: SportChoice | null) =>
  openCompetitions(ctx).filter((item) => competitionSport(item) === sport);
