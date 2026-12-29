import { CARD_SEGMENTS } from '../../../utils/fights';
import { defaultScoringRules, toDraft } from '../../../utils/scoringRules';
import { ALL_MATCHES } from '../../matchSelection/matchSelection';
import {
  allowsCustomCompetition,
  competitionsOfSport,
  competitionSport,
  type DraftContext,
} from './competitions';
import { formatsOffered, formatUnavailableReason } from './formats';
import {
  cardSelectionApplies,
  matchSelectionApplies,
  pichichiApplies,
  scoringEditable,
  type LeagueDraft,
} from './leagueDraft';
import { defaultLockMode, lockModesFor } from './lock';
import { seasonPhasesAvailable } from './seasonPhases';
import {
  tennisCompetition,
  tennisDrawChoices,
  tennisScopeCompetitions,
  tennisScopeDrawChoices,
} from './tennis';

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

/** Deporte y competición: se quita la competición que ya no es del deporte o que ha terminado. */
function normalizeCompetition(next: LeagueDraft, ctx: DraftContext) {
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
  if (!allowsCustomCompetition(next.sport)) {
    next.custom = false;
    // Una sola competición y ninguna propia (la F1): no hay nada que elegir.
    const only = competitionsOfSport(ctx, next.sport);
    if (next.sport && only.length === 1) next.competitionId = only[0].id;
  }
  if (next.custom) next.competitionId = null;
  if (next.sport === 'TENNIS') normalizeTennis(next, ctx);
}

function normalizeFormat(next: LeagueDraft, ctx: DraftContext) {
  if (next.poolFormat && formatUnavailableReason(next.poolFormat, next, ctx))
    next.poolFormat = null;
  // Con la competición elegida, el primer modo que admite (el habitual) queda marcado: quien
  // quiera otro lo cambia, y nadie se topa con «Elige un modo de juego» al pulsar Siguiente.
  if (next.poolFormat == null && (next.competitionId != null || next.custom))
    next.poolFormat =
      formatsOffered(next, ctx).find((format) => !formatUnavailableReason(format, next, ctx)) ??
      null;
  // Temporada completa: se quitan las fases que ya no se pueden jugar. Al elegir el modo o cambiar de
  // competición, sin ninguna, se marcan todas las que se pueden; si las quita quien crea, se quedan quitadas.
  if (next.poolFormat === 'SEASON') {
    const available = seasonPhasesAvailable(next, ctx);
    const kept = next.seasonPhases.filter((phase) => available.includes(phase));
    const proposed = next.phasesCompetitionId === next.competitionId;
    next.seasonPhases = kept.length || proposed ? kept : available;
    next.phasesCompetitionId = next.competitionId;
  } else {
    if (next.seasonPhases.length) next.seasonPhases = [];
    next.phasesCompetitionId = null;
  }
}

function normalizeLock(next: LeagueDraft, ctx: DraftContext) {
  if (!lockModesFor(next, ctx).some((item) => item.value === next.lockMode))
    next.lockMode = defaultLockMode(next, ctx);
}

/** Los partidos elegidos son de una competición: al cambiarla (o el formato) entran todos. */
function normalizeMatches(next: LeagueDraft, ctx: DraftContext) {
  if (!matchSelectionApplies(next, ctx)) {
    if (next.matches.mode !== 'ALL') next.matches = ALL_MATCHES;
    next.matchesCompetitionId = null;
  } else if (next.matchesCompetitionId !== next.competitionId) {
    next.matches = ALL_MATCHES;
    next.matchesCompetitionId = next.competitionId;
  }
  // La serie solo cuenta en una liga de la UFC con todas las veladas.
  const cards = cardSelectionApplies(next, ctx);
  if (!cards || next.matches.mode !== 'ALL') next.eventSeries = null;
  // Las partes de la cartelera solo cuentan en la UFC; en otra competición, la velada completa.
  if (!cards && next.cardSegments.length !== CARD_SEGMENTS.length)
    next.cardSegments = [...CARD_SEGMENTS];
}

function normalizeScoring(next: LeagueDraft) {
  if (!scoringEditable(next)) next.customScoring = false;
  if (next.customScoring) return;
  // Sin personalizar, la puntuación es la del deporte (la del tenis no es la del fútbol).
  const defaults = toDraft(defaultScoringRules(next.sport));
  if (JSON.stringify(defaults) !== JSON.stringify(next.scoring)) next.scoring = defaults;
}

/**
 * Deja coherente lo que depende de elecciones anteriores: al cambiar de deporte, de competición o de
 * formato se quitan la competición, el formato, el cierre o el pichichi que ya no aplican. Cada paso
 * mira lo que dejaron los anteriores, así que el orden cuenta.
 */
export function normalizeDraft(draft: LeagueDraft, ctx: DraftContext): LeagueDraft {
  const next = { ...draft };
  normalizeCompetition(next, ctx);
  normalizeFormat(next, ctx);
  normalizeLock(next, ctx);
  if (!pichichiApplies(next, ctx)) next.pichichi = false;
  normalizeMatches(next, ctx);
  normalizeScoring(next);
  return next;
}
