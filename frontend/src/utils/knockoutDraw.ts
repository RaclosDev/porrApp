import { chosenBefore, chosenLater, chosenNow, undoneElsewhere, type Choice } from './chosenAt';
import type { KnockoutRound, KnockoutTie } from '../services/api';
import type { Match, PredictionData } from '../types/api';
import { seriesLengths, seriesRoundTitle } from './nbaPlayoffs';

/** Elecciones por ronda y cruce; null en los cruces sin elegir. */
export type KnockoutPicks = (string | null)[][];

/** En la NBA, en cuántos partidos se gana cada serie, alineado con las elecciones; null sin elegir. */
export type SeriesGames = (number | null)[][];

const TITLES: Record<string, string> = {
  playoff: 'Playoff',
  r32: 'Dieciseisavos',
  r16: 'Octavos',
  qf: 'Cuartos',
  sf: 'Semifinales',
  final: 'Final',
};

export const knockoutRoundTitle = (round: string, series = false, short = false) =>
  series ? seriesRoundTitle(round, short) : (TITLES[round] ?? round);

/** Elecciones guardadas, alineadas con los cruces de cada ronda. */
export function picksFromSaved(
  rounds: KnockoutRound[],
  saved: (string | null)[][] | undefined,
): KnockoutPicks {
  return rounds.map((round, index) =>
    round.ties.map((tie, position) => {
      const pick = saved?.[index]?.[position] ?? null;
      return pick && (pick === tie.home || pick === tie.away) ? pick : null;
    }),
  );
}

/** Partidos elegidos guardados: solo en series a más de un partido y donde hay ganador elegido. */
export function gamesFromSaved(
  rounds: KnockoutRound[],
  picks: KnockoutPicks,
  saved: (number | null)[][] | undefined,
): SeriesGames {
  return rounds.map((round, index) =>
    round.ties.map((_, position) => {
      const games = saved?.[index]?.[position] ?? null;
      if (games == null || (round.bestOf ?? 0) < 2 || !picks[index]?.[position]) return null;
      return seriesLengths(round.bestOf ?? 0).includes(games) ? games : null;
    }),
  );
}

/** Elecciones sin enviar. `base` y `sent`: las rondas y los partidos del servidor, en JSON. */
export interface KnockoutDraft {
  base: string;
  /** Fecha de lo guardado en `base`. */
  baseAt?: number;
  sent?: string[];
  picks: KnockoutPicks;
  games: SeriesGames;
  /** Cuándo se tocó cada cruce («ronda.cruce»). */
  times?: Record<string, Choice>;
}

/** Cuándo se tocó cada cruce: lo que no cambia respecto al borrador anterior (o a lo guardado) conserva su hora. */
export function pickTimes(
  previous: { picks: KnockoutPicks; games: SeriesGames; times?: KnockoutDraft['times'] },
  picks: KnockoutPicks,
  games: SeriesGames,
): Record<string, Choice> {
  const times: Record<string, Choice> = {};
  picks.forEach((row, i) =>
    row.forEach((pick, j) => {
      const key = `${i}.${j}`;
      const same =
        (pick ?? null) === (previous.picks[i]?.[j] ?? null) &&
        (games[i]?.[j] ?? null) === (previous.games[i]?.[j] ?? null);
      const time = same ? previous.times?.[key] : chosenNow();
      if (time) times[key] = time;
    }),
  );
  return times;
}

/** Elecciones y partidos alineados con los cruces. */
function alignedWith(
  rounds: KnockoutRound[],
  savedPicks?: KnockoutPicks,
  savedGames?: SeriesGames,
) {
  const picks = picksFromSaved(rounds, savedPicks);
  return { picks, games: gamesFromSaved(rounds, picks, savedGames) };
}

/**
 * Repone lo guardado en los cruces ya cerrados y deja el resto como se ha elegido, igual que `keepClosed` en
 * los cuadros propios. Null si no cambia nada cerrado.
 */
export function keepClosedTies(
  rounds: KnockoutRound[],
  isLocked: (round: number, tie: number) => boolean,
  chosen: Pick<KnockoutDraft, 'picks' | 'games'>,
  base: string,
  saved: Pick<PredictionData, 'customRounds' | 'customSeriesGames'> | null | undefined,
) {
  const { picks, games } = alignedWith(rounds, chosen.picks, chosen.games);
  const server = alignedWith(rounds, saved?.customRounds, saved?.customSeriesGames);
  const before = alignedWith(rounds, ...(JSON.parse(base) as [KnockoutPicks, SeriesGames]));
  let changed = false;
  let touched = false;
  let lost = false;
  picks.forEach((row, i) =>
    row.forEach((pick, j) => {
      const differs = (other: typeof server) =>
        pick !== other.picks[i][j] || games[i][j] !== other.games[i][j];
      if (!isLocked(i, j) || !differs(server)) return;
      const mine = differs(before);
      changed = true;
      touched ||= mine;
      lost ||= mine && !server.picks[i][j];
      row[j] = server.picks[i][j];
      games[i][j] = server.games[i][j];
    }),
  );
  return changed ? { picks, games, touched, lost } : null;
}

/**
 * Mezcla cruce a cruce lo elegido sin red con lo guardado: manda lo elegido, salvo donde la ronda ya se ha
 * cerrado (`discarded`) o donde se eligió más tarde desde otro dispositivo (`overridden`).
 * `savedAt`: cuándo se eligió lo guardado.
 */
export function mergeKnockoutDraft(
  rounds: KnockoutRound[],
  isLocked: (round: number, tie: number) => boolean,
  draft: KnockoutDraft,
  saved: Pick<PredictionData, 'customRounds' | 'customSeriesGames'> | null | undefined,
  savedAt?: number | null,
) {
  const parse = (json: string) =>
    alignedWith(rounds, ...(JSON.parse(json) as [KnockoutPicks, SeriesGames]));
  const server = alignedWith(rounds, saved?.customRounds, saved?.customSeriesGames);
  const mine = alignedWith(rounds, draft.picks, draft.games);
  const base = parse(draft.base);
  const sent = (draft.sent ?? []).map(parse);
  const known = [base, ...sent];
  const text = ({ picks, games }: typeof mine) => JSON.stringify([picks, games]);
  const undone = undoneElsewhere(
    { base: text(base), baseAt: draft.baseAt, sent: sent.map(text) },
    text(server),
    savedAt,
  );
  const picks = server.picks.map((row) => [...row]);
  const games = server.games.map((row) => [...row]);
  let changed = false;
  let discarded = 0;
  let overridden = 0;
  rounds.forEach((round, i) =>
    round.ties.forEach((_, j) => {
      const same = (a: typeof mine, b: typeof mine) =>
        a.picks[i][j] === b.picks[i][j] && a.games[i][j] === b.games[i][j];
      if (same(mine, server)) return;
      const choice = draft.times?.[`${i}.${j}`];
      if (undone && known.some((one) => !same(one, base)) && chosenBefore(choice, savedAt)) {
        overridden++;
        return;
      }
      if (
        !known.some((one) => same(server, one)) &&
        (same(mine, base) || !chosenLater(choice, savedAt))
      ) {
        if (!same(mine, base)) overridden++;
        return;
      }
      if (isLocked(i, j)) {
        discarded++;
        return;
      }
      picks[i][j] = mine.picks[i][j];
      games[i][j] = mine.games[i][j];
      changed = true;
    }),
  );
  return { picks, games, changed, discarded, overridden };
}

/**
 * Predicción lista para guardar: una lista por ronda con la elección de cada cruce (vacía si no se
 * eligió ninguno) y el campeón, que es el elegido en la final. Null si aún no hay ninguna elección.
 * En la NBA lleva también en cuántos partidos se gana cada serie elegida.
 */
export function knockoutPrediction(
  rounds: KnockoutRound[],
  picks: KnockoutPicks,
  userName: string,
  predictionName: string,
  games: SeriesGames = [],
  /** Había algo guardado: quitarlo todo también se envía. */
  hadPicks = false,
): PredictionData | null {
  const customRounds = rounds.map((round, index) => {
    const row = round.ties.map((_, position) => picks[index]?.[position] ?? null);
    return row.some(Boolean) ? row : [];
  });
  while (customRounds.length > 0 && customRounds[customRounds.length - 1].length === 0) {
    customRounds.pop();
  }
  if (customRounds.length === 0 && !hadPicks) return null;
  const last = rounds[rounds.length - 1];
  const champion =
    last?.round === 'final' && customRounds.length === rounds.length
      ? (customRounds[rounds.length - 1][0] ?? null)
      : null;
  const customSeriesGames = customRounds.map((row, index) =>
    row.length === 0
      ? []
      : row.map((pick, position) => (pick ? (games[index]?.[position] ?? null) : null)),
  );
  return {
    user: userName,
    prediction: predictionName.trim() || userName || 'Mi predicción',
    groups: {},
    customRounds,
    ...(customSeriesGames.some((row) => row.some((value) => value != null))
      ? { customSeriesGames }
      : {}),
    r16: [],
    champion,
  };
}

/** Goles de cada equipo en el cruce, sumando los partidos jugados (null si aún no se ha jugado ninguno). */
export function tieAggregate(
  tie: KnockoutTie,
  matches: Map<number, Match>,
): { home: number; away: number } | null {
  let home = 0;
  let away = 0;
  let played = false;
  for (const id of tie.matchIds) {
    const match = matches.get(id);
    if (!match || match.homeScore == null || match.awayScore == null) continue;
    if (!match.finished && match.status !== 'LIVE' && match.status !== 'PAUSED') continue;
    played = true;
    const straight = match.home === tie.home;
    home += straight ? match.homeScore : match.awayScore;
    away += straight ? match.awayScore : match.homeScore;
  }
  return played ? { home, away } : null;
}

/**
 * Ronda que se abre al entrar: la primera con algo por elegir (`pending`) o, si no hay, la primera sorteada con
 * algún cruce sin decidir, o la última sorteada.
 */
export function defaultKnockoutRound(rounds: KnockoutRound[], pending: boolean[] = []): number {
  const toPick = pending.indexOf(true);
  if (toPick >= 0) return toPick;
  const open = rounds.findIndex((round) => round.drawn && round.ties.some((tie) => !tie.winner));
  if (open >= 0) return open;
  for (let index = rounds.length - 1; index >= 0; index--) {
    if (rounds[index].ties.length > 0) return index;
  }
  return 0;
}

/** Escudos de los equipos, sacados de los partidos de la competición. */
export function logosOf(matches: Match[]): Record<string, string | null> {
  const logos: Record<string, string | null> = {};
  for (const match of matches) {
    logos[match.home] ??= match.homeLogo || match.homeTeamLogo;
    logos[match.away] ??= match.awayLogo || match.awayTeamLogo;
  }
  return logos;
}
