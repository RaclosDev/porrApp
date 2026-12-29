/** Lo que solo hace falta al enviar predicciones pendientes: fuera de `matchday`, que va en el arranque. */
import type { FightMethod, MatchdayFixture, MatchdayPredictionInput } from '../types/api';
import { chosenLater, chosenNow, chosenTime, lateChoice } from './chosenAt';
import {
  displayRoundLabel,
  EMPTY_PREDICTION,
  hasPrediction,
  isSendable,
  pickKey,
  roundLabelFor,
  savedPrediction,
  unsentCount,
  unsentIds,
  type Draft,
} from './matchday';

/** Aviso de deshacer un cambio de equipo: tapa el sitio donde sale el error y sobra si la elección se rechaza. */
export const SURVIVOR_UNDO = 'survivor-undo';

/** Lo elegido sin red no se envía si en otro dispositivo se eligió más tarde, o si no se sabe cuál fue antes. */
export const OVERRIDDEN_TEXT = 'Se ha quedado lo que guardaste en otro dispositivo.';

/** El servidor no admite más predicciones en un envío; el resto sale en el siguiente. */
export const MAX_PER_REQUEST = 200;

/** El borrador con los cambios, que recuerdan lo guardado antes y lo que ya se pudo enviar de ese partido. */
export function editDraft(draft: Draft, fixtures: MatchdayFixture[], changes: Draft): Draft {
  const next = { ...draft };
  for (const [id, pick] of Object.entries(changes)) {
    const before = draft[id];
    const fixture = fixtures.find((f) => String(f.matchId) === id);
    const known = before
      ? before.known && [...new Set([...before.known, pickKey(before)])]
      : fixture && [pickKey(savedPrediction(fixture))];
    next[id] = { ...pick, known, ...chosenNow() };
  }
  return next;
}

export interface MergedDraft {
  /** Lo que muestran los inputs de cada partido recibido. */
  predictions: Draft;
  /** Borrador que se conserva: lo de partidos abiertos sin guardar y lo de los que no han llegado. */
  draft: Draft;
  /** Predicciones que se pierden: su partido se cerró sin que llegaran a guardarse. */
  discarded: number;
  /** De ellas, las de partidos que han quitado de la liga. */
  removed?: number;
  /** Las que no se envían porque después se cambiaron en otro dispositivo. */
  overridden: number;
  /** Superviviente: por qué se pierde cada elección que el servidor ya no admite. */
  rejected?: string[];
}

/**
 * Sin nada guardado en un partido en el que lo había, en superviviente es que se eligió otro de la jornada:
 * cuenta cuándo.
 */
const chosenInRound = (fixtures: MatchdayFixture[], fixture: MatchdayFixture): number | null =>
  Math.max(
    0,
    ...fixtures
      .filter((f) => roundLabelFor(f) === roundLabelFor(fixture))
      .map((f) => f.predChosenAt ?? 0),
  ) || null;

/**
 * Combina los partidos del servidor con el borrador local.
 *
 * En un partido abierto manda el borrador; en uno bloqueado (o con la liga cerrada), lo guardado en el
 * servidor, y su borrador se descarta. Lo que ya está guardado igual sale del borrador, y también lo que
 * se eligió más tarde en otro dispositivo: manda lo del servidor. El de los
 * partidos que no vienen en `fixtures` (otras jornadas) se conserva tal cual.
 *
 * Con un guardado en camino (`saving`) no se quita nada: aún no se sabe qué ha aceptado el servidor.
 */
export function mergeDraftWithServer(
  fixtures: MatchdayFixture[],
  draft: Draft,
  { saving = false, leagueLocked = false } = {},
): MergedDraft {
  const kept: Draft = { ...draft };
  const closedRounds = new Set<string>();
  let discarded = 0;
  let overridden = 0;
  if (!saving) {
    fixtures.forEach((f) => {
      const d = draft[f.matchId];
      if (!d) return;
      const saved = pickKey(savedPrediction(f));
      const same = pickKey(d) === saved;
      const changed =
        !same &&
        d.known &&
        !d.known.includes(saved) &&
        !chosenLater(d, f.predChosenAt ?? chosenInRound(fixtures, f));
      if (!same && !changed && !f.locked && !leagueLocked) return;
      delete kept[f.matchId];
      if (same || !hasPrediction(d)) return;
      if (changed) {
        overridden++;
        return;
      }
      discarded++;
      closedRounds.add(roundLabelFor(f));
    });
    // Superviviente: si el cambio de equipo no llegó a tiempo, sigue valiendo el elegido antes.
    closedRounds.forEach((round) => {
      const inRound = fixtures.filter((f) => kept[f.matchId] && roundLabelFor(f) === round);
      if (inRound.some((f) => hasPrediction(kept[f.matchId]))) return;
      inRound.forEach((f) => delete kept[f.matchId]);
    });
  }
  const predictions: Draft = {};
  fixtures.forEach((f) => {
    const d = kept[f.matchId];
    if (!d) {
      predictions[f.matchId] = savedPrediction(f);
      return;
    }
    predictions[f.matchId] = {
      homeScore: d.homeScore ?? '',
      awayScore: d.awayScore ?? '',
      sign: d.sign || '',
      ...(f.fight ? { method: d.method || '', round: d.round || '' } : {}),
    };
  });
  return { predictions, draft: kept, discarded, overridden };
}

/**
 * Lo que se envía: todo el borrador de la liga, también el de otras jornadas, menos los partidos que ya
 * se sabe que están cerrados y los marcadores a medias.
 */
export function buildSubmission(
  fixtures: MatchdayFixture[],
  draft: Draft,
): MatchdayPredictionInput[] {
  const closed = new Set(fixtures.filter((f) => f.locked).map((f) => String(f.matchId)));
  return Object.entries(draft)
    .filter(([matchId, pred]) => !closed.has(matchId) && isSendable(pred))
    .map(([matchId, pred]) => ({
      matchId: Number(matchId),
      homeScore: pred.homeScore !== '' ? parseInt(pred.homeScore, 10) : null,
      awayScore: pred.awayScore !== '' ? parseInt(pred.awayScore, 10) : null,
      sign: pred.sign || null,
      // Solo las peleas llevan método, aunque sea vacío.
      ...(pred.method !== undefined
        ? {
            method: (pred.method || null) as FightMethod | null,
            round: pred.round ? parseInt(pred.round, 10) : null,
          }
        : {}),
      ...lateChoice(pred),
    }));
}

/**
 * Borrador sin lo que ya se ha guardado. Un partido que se ha vuelto a cambiar mientras se
 * guardaba conserva el cambio nuevo, para enviarlo en el siguiente guardado.
 */
export function withoutSaved(draft: Draft, saved: MatchdayPredictionInput[]): Draft {
  const rest = { ...draft };
  saved.forEach((item) => {
    const current = rest[item.matchId];
    if (!current) return;
    const same =
      (current.sign || null) === item.sign &&
      (current.homeScore === '' ? null : parseInt(current.homeScore, 10)) === item.homeScore &&
      (current.awayScore === '' ? null : parseInt(current.awayScore, 10)) === item.awayScore &&
      (current.method || null) === (item.method ?? null) &&
      (current.round ? parseInt(current.round, 10) : null) === (item.round ?? null);
    if (same) delete rest[item.matchId];
  });
  return rest;
}

/**
 * Los partidos con lo que se acaba de guardar, sin esperar a pedirlos otra vez: si se corta la red justo
 * entonces, lo siguiente que se elija parte de lo que de verdad hay en el servidor. En superviviente
 * (`survivor`), guardar un equipo quita el que hubiera en su jornada.
 */
export const withSent =
  (items: MatchdayPredictionInput[], survivor: boolean) =>
  (fixtures: unknown): unknown => {
    if (!Array.isArray(fixtures)) return fixtures;
    const all = fixtures as MatchdayFixture[];
    const sent = new Map(items.map((item) => [item.matchId, item]));
    const replaced = new Set(
      survivor ? all.filter((f) => sent.get(f.matchId)?.sign).map(roundLabelFor) : [],
    );
    return all.map((fixture) => {
      const item = sent.get(fixture.matchId);
      if (!item)
        return replaced.has(roundLabelFor(fixture)) ? { ...fixture, predSign: null } : fixture;
      return {
        ...fixture,
        predSign: item.sign,
        predHomeScore: item.homeScore,
        predAwayScore: item.awayScore,
        ...(item.method === undefined
          ? {}
          : { predMethod: item.method, predRound: item.round ?? null }),
      };
    });
  };

/** Aviso de lo que no llegó a guardarse; `removed`, las de partidos que han quitado de la liga. */
export const discardedText = (count: number, removed = 0) => {
  if (count === 1)
    return `Una predicción no se guardó: ${removed ? 'ese partido ya no está en la liga' : 'el partido ya estaba cerrado'}.`;
  const reason =
    removed === 0
      ? 'los partidos ya estaban cerrados'
      : removed === count
        ? 'esos partidos ya no están en la liga'
        : 'los partidos ya estaban cerrados o ya no están en la liga';
  return `${count} predicciones no se guardaron: ${reason}.`;
};

/** Jornadas del borrador con otro partido elegido más tarde desde otro dispositivo. */
export function newerInRound(fixtures: MatchdayFixture[], draft: Draft): Set<string> {
  const rounds = new Set<string>();
  for (const id of unsentIds(draft)) {
    const mine = fixtures.find((f) => String(f.matchId) === id);
    const at = chosenTime(draft[id]);
    if (!mine || !at) continue;
    const round = roundLabelFor(mine);
    const other = fixtures.some(
      (f) => !draft[f.matchId] && roundLabelFor(f) === round && (f.predChosenAt ?? 0) >= at,
    );
    if (other) rounds.add(round);
  }
  return rounds;
}

/**
 * Superviviente: una sola elección por jornada, porque con dos el servidor rechaza el envío entero. Si el
 * borrador trae más (sin red, desde dos pestañas), se queda una y las demás se vacían.
 */
export function onePickPerRound(fixtures: MatchdayFixture[], merged: MergedDraft): MergedDraft {
  const unsent = new Set(unsentIds(merged.draft));
  const kept = new Map<string, MatchdayFixture>();
  const cleared: Draft = {};
  const newer = newerInRound(fixtures, merged.draft);
  if (newer.size > 0) {
    const inNewer = new Set(
      fixtures.filter((f) => newer.has(roundLabelFor(f))).map((f) => String(f.matchId)),
    );
    const draft = Object.fromEntries(
      Object.entries(merged.draft).filter(([id]) => !inNewer.has(id)),
    );
    const saved = Object.fromEntries(
      fixtures
        .filter((f) => inNewer.has(String(f.matchId)))
        .map((f) => [f.matchId, savedPrediction(f)]),
    );
    return onePickPerRound(fixtures, {
      ...merged,
      draft,
      predictions: { ...merged.predictions, ...saved },
      overridden: merged.overridden + newer.size,
    });
  }
  for (const fixture of fixtures) {
    if (!unsent.has(String(fixture.matchId))) continue;
    const round = roundLabelFor(fixture);
    const previous = kept.get(round);
    if (previous) cleared[previous.matchId] = EMPTY_PREDICTION;
    kept.set(round, fixture);
  }
  // Los huecos de una jornada en la que ya no queda nada por enviar taparían lo guardado.
  const gaps = fixtures.filter((f) => merged.draft[f.matchId] && !kept.has(roundLabelFor(f)));
  if (gaps.length > 0) {
    const draft = { ...merged.draft };
    const predictions = { ...merged.predictions };
    for (const f of gaps) {
      delete draft[f.matchId];
      predictions[f.matchId] = savedPrediction(f);
    }
    merged = { ...merged, draft, predictions };
  }
  if (Object.keys(cleared).length === 0) return merged;
  return {
    ...merged,
    draft: editDraft(merged.draft, fixtures, cleared),
    predictions: { ...merged.predictions, ...cleared },
  };
}

/**
 * El borrador sin lo que el servidor ya no admite, con la temporada entera a la vista: lo de partidos
 * cerrados y lo de los que ya no están en la liga.
 */
function withoutClosed(season: MatchdayFixture[], draft: Draft): MergedDraft {
  const merged = mergeDraftWithServer(season, draft);
  const inLeague = new Set(season.map((fixture) => String(fixture.matchId)));
  const rest = Object.fromEntries(Object.entries(merged.draft).filter(([id]) => inLeague.has(id)));
  const removed = unsentCount(merged.draft) - unsentCount(rest);
  return { ...merged, draft: rest, discarded: merged.discarded + removed, removed };
}

/** Superviviente: la elección guardada de cada jornada ya cerrada; en esa jornada no se admite otra. */
export const closedPick = (fixtures: MatchdayFixture[], round: string) =>
  fixtures.find((f) => f.locked && roundLabelFor(f) === round && hasPrediction(savedPrediction(f)));

/**
 * Superviviente: el borrador sin las elecciones que el servidor rechazaría, y con ellas el envío entero: las de
 * una jornada con la elección ya cerrada, las de un equipo usado en otra y, si ya ha caído, todas. En su jornada
 * vuelve a verse lo guardado.
 */
export function withoutRejected(
  fixtures: MatchdayFixture[],
  merged: MergedDraft,
  eliminated = false,
): MergedDraft {
  const unsent = new Set(unsentIds(merged.draft));
  const picks = fixtures
    .filter((f) => unsent.has(String(f.matchId)))
    .map((f) => {
      const home = merged.draft[f.matchId].sign === '1';
      return {
        round: roundLabelFor(f),
        teamId: home ? f.homeTeamId : f.awayTeamId,
        team: home ? f.homeTeam : f.awayTeam,
      };
    });
  const rejected = new Map<string, string>();
  for (const { round, team } of picks) {
    if (eliminated) rejected.set(round, `${team} no se guardó: ya estás eliminado.`);
    else if (closedPick(fixtures, round))
      rejected.set(
        round,
        `${team} no se guardó: tu elección de ${displayRoundLabel(round)} ya estaba cerrada.`,
      );
  }
  // Quitar una elección devuelve la guardada de su jornada, que puede chocar con otra: se repasa hasta el final.
  for (let again = true; again;) {
    again = false;
    const kept = picks.filter(({ round }) => !rejected.has(round));
    const changing = new Set(kept.map(({ round }) => round));
    const used = new Map<number, string>();
    for (const f of fixtures) {
      const teamId = f.predSign === '1' ? f.homeTeamId : f.predSign === '2' ? f.awayTeamId : null;
      const round = roundLabelFor(f);
      if (teamId != null && f.status !== 'CANCELLED' && !changing.has(round))
        used.set(teamId, round);
    }
    for (const { round, team, teamId } of kept) {
      if (teamId == null) continue;
      const usedIn = used.get(teamId);
      if (usedIn === undefined) used.set(teamId, round);
      else {
        rejected.set(
          round,
          `${team} no se guardó: ya lo elegiste en ${displayRoundLabel(usedIn)}.`,
        );
        again = true;
        break;
      }
    }
  }
  if (rejected.size === 0) return merged;
  const lost = fixtures.filter((f) => rejected.has(roundLabelFor(f)));
  const draft = { ...merged.draft };
  const predictions = { ...merged.predictions };
  lost.forEach((f) => {
    delete draft[f.matchId];
    predictions[f.matchId] = savedPrediction(f);
  });
  return { ...merged, draft, predictions, rejected: [...rejected.values()] };
}

/**
 * El borrador con solo lo que el servidor admite, con la temporada recién pedida: lo que se envía sale siempre de
 * aquí. En superviviente (`survivor`), además, un equipo por jornada y sin los que rechazaría.
 */
export function sendableDraft(
  season: MatchdayFixture[],
  draft: Draft,
  { survivor, eliminated = false }: { survivor: boolean; eliminated?: boolean },
): MergedDraft {
  const open = withoutClosed(season, draft);
  return survivor ? withoutRejected(season, onePickPerRound(season, open), eliminated) : open;
}
