import type { PoolFormat } from '../../../types/api';
import { allowsDraw } from '../../../utils/matchday';
import { isNbaRegularSeason } from '../../../utils/nbaPlayoffs';
import type { DraftContext } from './competitions';
import {
  isFightNights,
  isKnockoutDraw,
  isNbaDraft,
  rulesSport,
  selectedCompetition,
  type LeagueDraft,
} from './leagueDraft';

/** Cómo se juega cada formato, contado a quien aún no lo conoce. */
const FORMAT_COPY: Record<PoolFormat, { title: string; text: string }> = {
  MATCH_DAY: {
    title: 'Por jornadas',
    text: 'Predices el marcador o el 1X2 de cada partido, jornada a jornada.',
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

/** Playoffs de la NBA: series del play-in a las Finales. */
const NBA_PLAYOFFS_COPY = {
  title: 'Playoffs',
  text: 'Eliges quién gana cada serie, del play-in a las Finales, y en cuántos partidos.',
};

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
