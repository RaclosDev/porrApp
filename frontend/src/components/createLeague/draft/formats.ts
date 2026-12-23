import type { PoolFormat } from '../../../types/api';
import { isNbaCompetition, isNbaRegularSeason } from '../../../utils/nbaPlayoffs';
import { isMatchBasedFormat } from '../../../utils/poolFormat';
import type { DraftContext, SportChoice } from './competitions';
import { selectedCompetition, type LeagueDraft } from './leagueDraft';

export const POOL_FORMAT_ORDER: PoolFormat[] = [
  'MATCH_DAY',
  'SURVIVOR',
  'FULL_BRACKET',
  'KNOCKOUTS_ONLY',
  'SEASON',
  'GRAND_PRIX',
];

/** Modos que se ofrecen para el deporte elegido: la Fórmula 1 solo se juega por Grandes Premios. */
export const formatsForSport = (sport: SportChoice | null): PoolFormat[] =>
  sport === 'FORMULA_1'
    ? ['GRAND_PRIX']
    : POOL_FORMAT_ORDER.filter((format) => format !== 'GRAND_PRIX');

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
    // Los Worlds tienen grupos, pero no se pronostican: la porra es su cuadro.
    (competition.groupStage === false || competition.groupTournament === false)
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
