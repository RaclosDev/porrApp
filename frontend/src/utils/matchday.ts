/**
 * Lógica pura de la pantalla de jornadas: etiquetas de jornada, borradores locales y el envío
 * de pronósticos. Sin React ni red, para poder probarla aparte.
 */
import type {
  FightInfo,
  FightMethod,
  MatchdayFixture,
  MatchdayPoints,
  MatchdayPredictionInput,
  SurvivorStatus,
} from '../types/api';
import { parseTennisScore, tennisScoreText } from './tennisScore';

/** Pronóstico en edición de un partido; los marcadores son el texto de los inputs. */
export interface DraftPrediction {
  homeScore: string;
  awayScore: string;
  sign: string;
  /** Pelea de la UFC: método elegido ('' o ausente si no). */
  method?: string;
  /** Pelea de la UFC: asalto elegido, como texto ('' o ausente si no). */
  round?: string;
  /** Lo que podía haber en el servidor al elegirlo. Si hay otra cosa, se cambió después en otro dispositivo. */
  known?: string[];
}

/** Pronósticos en edición por id de partido. */
export type Draft = Record<string, DraftPrediction>;

export type MatchSign = '1' | 'X' | '2';

/** `UPCOMING`: todos los que no han terminado; `PENDING`: abiertos y sin pronóstico. */
export type StatusFilter = 'UPCOMING' | 'PENDING' | 'FINISHED';

/**
 * Si se puede predecir el empate: solo en el fútbol (y en las competiciones propias, sin deporte). En la NFL,
 * la NBA, el LoL, el tenis y la UFC se elige quién gana.
 */
export const allowsDraw = (sport: string | null | undefined): boolean =>
  sport == null || sport === 'FOOTBALL';

/** Lo que guarda el backend al puntuar un signo: pensado para el 1X2 del fútbol. */
const SIGN_DETAILS = /^(Acierto de signo 1X2|Sin acierto en signo)/;

/**
 * El desglose de puntos de un partido dicho en claro. El del signo, que el backend guarda pensado para el
 * 1X2 («Acierto de signo 1X2 (3 pts)»), pasa a «Acertaste el signo» o «No acertaste»; sin empate (NFL,
 * NBA…) se habla del ganador. Los puntos van aparte, también en los marcadores del fútbol. Los demás
 * desgloses (series del LoL, sets del tenis) se dejan tal cual.
 */
export const scoringDetailsText = (
  details: string | null | undefined,
  sport: string | null | undefined,
  scored: boolean,
): string | null => {
  if (!details) return null;
  if (allowsDraw(sport)) {
    if (details.startsWith('Resultado exacto')) return 'Resultado exacto';
    if (details.includes('con diferencia de goles')) return 'Acertaste el signo y la diferencia';
    if (details.startsWith('Sin acierto en resultado')) return 'No acertaste el signo';
  }
  if (!SIGN_DETAILS.test(details)) return details;
  if (allowsDraw(sport)) return scored ? 'Acertaste el signo' : 'No acertaste el signo';
  return scored ? 'Acertaste el ganador' : 'No acertaste el ganador';
};

const OVERTIMES = /^(\d*)OT$/;
const PENALTIES = /^PEN (\d+)-(\d+)$/;

/**
 * Cómo acabó un partido terminado más allá del marcador, a partir de su `displayClock` (`MatchClock` en el
 * servidor): «prórroga» (`OT`, `AET`), «2 prórrogas» (`2OT`) o «4-2 en penaltis» (`PEN 4-2`). Si no, null.
 */
export const resultNote = (displayClock: string | null | undefined): string | null => {
  const clock = displayClock?.trim() ?? '';
  if (clock === 'AET') return 'prórroga';
  const overtime = OVERTIMES.exec(clock);
  if (overtime) {
    const count = Number(overtime[1] || 1);
    return count > 1 ? `${count} prórrogas` : 'prórroga';
  }
  const penalties = PENALTIES.exec(clock);
  return penalties ? `${penalties[1]}-${penalties[2]} en penaltis` : null;
};

/**
 * «Final» o, si hubo prórroga o penaltis, «Final · prórroga». En el tenis, con los juegos de cada set:
 * «Final · 6-4 3-6 7-6(5)».
 */
export const finishedLabel = (displayClock: string | null | undefined): string => {
  const tennis = parseTennisScore(displayClock);
  if (tennis) return `Final · ${tennisScoreText(tennis)}`;
  const note = resultNote(displayClock);
  return note ? `Final · ${note}` : 'Final';
};

/** El minuto, el cuarto o «Descanso» de un partido en juego; null si no hay reloj que enseñar (tenis incluido). */
export const liveClock = (displayClock: string | null | undefined): string | null => {
  const clock = displayClock?.trim() ?? '';
  return !clock || resultNote(clock) || parseTennisScore(clock) ? null : clock;
};

/**
 * Etiqueta de un partido en juego con el reloj que manda el servidor (`MatchClock`): el cuarto en la NBA y
 * la NFL («En juego · 3.er cuarto · 5:00»), el minuto en fútbol («En juego · 67'») o «Descanso». Sin reloj,
 * «En juego».
 */
export const liveLabel = (displayClock: string | null | undefined): string => {
  const clock = liveClock(displayClock);
  if (!clock) return 'En juego';
  return clock === 'Descanso' ? clock : `En juego · ${clock}`;
};

export const EMPTY_PREDICTION: DraftPrediction = { homeScore: '', awayScore: '', sign: '' };

/** Jornada visible de un partido; es la misma etiqueta que usa el backend (`MatchRound.label`). */
export const roundLabelFor = (fixture: MatchdayFixture): string =>
  fixture.groupName
    ? `Grupo ${fixture.groupName}`
    : fixture.round && fixture.round !== 'group'
      ? fixture.round
      : fixture.matchDate
        ? `Fecha ${fixture.matchDate.slice(0, 10)}`
        : 'Sin jornada';

const DATE_ROUND = /^Fecha (\d{4})-(\d{2})-(\d{2})$/;
/** Semana de una liga que junta varias competiciones, por la fecha de su lunes. */
const WEEK_ROUND = /^Semana (\d{4})-(\d{2})-(\d{2})$/;
const WEEK_DAY_FORMAT = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const ROUND_DAY_FORMAT = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
});

/** Texto que se muestra para una jornada: «Fecha 2026-11-24» pasa a «Martes 24 nov»; el resto no cambia. */
/** Rondas eliminatorias tal como llegan del proveedor. */
const KNOCKOUT_LABELS: Record<string, string> = {
  playoff: 'Playoff',
  r32: 'Dieciseisavos',
  r16: 'Octavos de final',
  qf: 'Cuartos de final',
  sf: 'Semifinales',
  third: 'Tercer puesto',
  final: 'Final',
  // Fase de grupos de las ATP Finals y las WTA Finals, y el play-in de la NBA y el LoL.
  roundrobin: 'Fase de grupos',
  playin: 'Play-in',
  // Rondas de la Copa del Rey antes de dieciseisavos.
  qualifying: 'Ronda previa',
  round1: 'Primera ronda',
  round2: 'Segunda ronda',
};

export function displayRoundLabel(label: string): string {
  if (KNOCKOUT_LABELS[label]) return KNOCKOUT_LABELS[label];
  const week = WEEK_ROUND.exec(label);
  if (week) {
    const monday = new Date(+week[1], +week[2] - 1, +week[3]);
    return `Semana del ${WEEK_DAY_FORMAT.format(monday).replace('.', '')}`;
  }
  const match = DATE_ROUND.exec(label);
  if (!match) return label;
  const text = ROUND_DAY_FORMAT.format(new Date(+match[1], +match[2] - 1, +match[3]))
    .replace(',', '')
    .replace('.', '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const LIVE_STATUSES = new Set(['LIVE', 'PAUSED', 'IN_PLAY', 'IN_PROGRESS']);

/** El partido está en juego: solo si lo marca el proveedor (ESPN), nunca deducido por la hora. */
export const isLiveFixture = (fixture: MatchdayFixture): boolean =>
  !fixture.finished && LIVE_STATUSES.has((fixture.status ?? '').toUpperCase());

/**
 * Algún partido ya debería haber empezado y no ha terminado: se refresca a menudo para recibir su
 * estado. No dice que esté en directo (eso es `isLiveFixture`).
 */
export const hasLiveMatch = (
  fixtures: MatchdayFixture[] | undefined,
  now: number = Date.now(),
): boolean =>
  Boolean(
    fixtures?.some((f) => !f.finished && f.matchDate != null && Date.parse(f.matchDate) <= now),
  );

/** El pronóstico tiene los dos marcadores o, al menos, un signo. */
export const hasPrediction = (prediction: DraftPrediction | undefined): boolean =>
  Boolean(
    prediction && ((prediction.homeScore !== '' && prediction.awayScore !== '') || prediction.sign),
  );

interface RoundList {
  rounds: string[];
  /** Primera jornada con partidos sin terminar; si todo ha terminado, la última. */
  current: string | null;
}

/** «Jornada 13» o, en la NFL, «Semana 9» (no «Semana 2026-11-02», que es de varias competiciones). */
const matchdayNumber = (label: string): number | null => {
  const match = /^(?:jornada|semana)\s+(\d+)$/i.exec(label.trim());
  return match ? Number(match[1]) : null;
};

/**
 * Ordena por número las jornadas «Jornada N» (un aplazado no adelanta una jornada a otra) sin
 * mover de su sitio las demás etiquetas, como las rondas de eliminatoria.
 */
export function sortNumberedRounds(rounds: string[]): string[] {
  const numbered = rounds
    .filter((r) => matchdayNumber(r) !== null)
    .sort((a, b) => (matchdayNumber(a) ?? 0) - (matchdayNumber(b) ?? 0));
  let next = 0;
  return rounds.map((r) => (matchdayNumber(r) !== null ? numbered[next++] : r));
}

/** Jornadas en el orden de los partidos (las numeradas, por número), con la jornada actual. */
export function roundsFromFixtures(fixtures: MatchdayFixture[]): RoundList {
  const seen = new Set<string>();
  fixtures.forEach((f) => seen.add(roundLabelFor(f)));
  const rounds = sortNumberedRounds([...seen]);
  if (rounds.length === 0) return { rounds, current: null };

  let activeIndex = rounds.findIndex((r) =>
    fixtures.some((f) => roundLabelFor(f) === r && !f.finished),
  );
  if (activeIndex === -1) activeIndex = rounds.length - 1;
  return { rounds, current: rounds[activeIndex] };
}

/** Jornadas del resumen por jornada de la liga (`/leaderboard/matchdays`). */
export function roundsFromMatchdays(matchdays: MatchdayPoints[]): RoundList {
  const rounds = matchdays.map((m) => m.label);
  const current = matchdays.find((m) => m.current)?.label ?? rounds[rounds.length - 1] ?? null;
  return { rounds, current };
}

const hasScored = (matchday: MatchdayPoints) =>
  matchday.finished ||
  Object.values(matchday.pointsByPrediction ?? {}).some((points) => Number(points) > 0);

/**
 * Jornada que abre el ranking: la actual en cuanto alguien ha puntuado en ella (o ha terminado); hasta
 * entonces, la última que sí tiene puntos, para no abrir una clasificación con todos a cero. Vale para
 * cualquier liga por rondas: jornadas, semanas, veladas, rondas de tenis o Grandes Premios.
 */
export function rankingMatchday(matchdays: MatchdayPoints[]): MatchdayPoints | null {
  if (matchdays.length === 0) return null;
  const flagged = matchdays.findIndex((matchday) => matchday.current);
  const currentIndex = flagged >= 0 ? flagged : matchdays.length - 1;
  for (let index = currentIndex; index >= 0; index--) {
    if (hasScored(matchdays[index])) return matchdays[index];
  }
  return matchdays[currentIndex];
}

/** Jornada que se muestra: la elegida si existe; si no, la actual o la primera. */
export const resolveRound = (selected: string | null, { rounds, current }: RoundList) =>
  selected && rounds.includes(selected) ? selected : (current ?? rounds[0] ?? null);

/** Interpreta el borrador guardado; `null` si no hay o no es un objeto. */
export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Draft) : null;
}

const scoreText = (score: number | null | undefined) =>
  score !== null && score !== undefined ? String(score) : '';

/** Predicción guardada en el servidor, con la forma del borrador. */
const savedPrediction = (f: MatchdayFixture): DraftPrediction => ({
  homeScore: scoreText(f.predHomeScore),
  awayScore: scoreText(f.predAwayScore),
  sign: f.predSign || '',
  ...(f.fight ? { method: f.predMethod || '', round: scoreText(f.predRound) } : {}),
});

const pickKey = (d: DraftPrediction): string =>
  [d.homeScore, d.awayScore, d.sign, d.method, d.round].map((field) => field || '').join('|');

/** El borrador con los cambios, que recuerdan lo guardado antes y lo que ya se pudo enviar de ese partido. */
export function editDraft(draft: Draft, fixtures: MatchdayFixture[], changes: Draft): Draft {
  const next = { ...draft };
  for (const [id, pick] of Object.entries(changes)) {
    const before = draft[id];
    const fixture = fixtures.find((f) => String(f.matchId) === id);
    const known = before
      ? before.known && [...new Set([...before.known, pickKey(before)])]
      : fixture && [pickKey(savedPrediction(fixture))];
    next[id] = { ...pick, known };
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
}

/**
 * Combina los partidos del servidor con el borrador local.
 *
 * En un partido abierto manda el borrador; en uno bloqueado (o con la liga cerrada), lo guardado en el
 * servidor, y su borrador se descarta. Lo que ya está guardado igual sale del borrador, y también lo que
 * se cambió después en otro dispositivo: manda lo del servidor. El de los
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
      const changed = !same && d.known && !d.known.includes(saved);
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

/** Los partidos con el plazo ya vencido a la hora `now` del servidor pasan a cerrados. */
export function closePastDeadline(
  fixtures: MatchdayFixture[],
  now: number | null,
): MatchdayFixture[] {
  const isPast = (f: MatchdayFixture) =>
    now !== null && !f.locked && Boolean(f.lockAt) && Date.parse(f.lockAt as string) <= now;
  if (!fixtures.some(isPast)) return fixtures;
  return fixtures.map((f) =>
    isPast(f) ? { ...f, locked: true, lockReason: f.lockReason ?? 'El plazo ha terminado' } : f,
  );
}

/**
 * Predicción de una pelea: quién gana ('1' o '2') y, si se quiere, el método y el asalto. El asalto
 * solo se guarda con un KO/TKO o una sumisión.
 */
export const withFightPick = (
  sign: '1' | '2',
  method: FightMethod | '' = '',
  round = '',
): DraftPrediction => ({
  homeScore: '',
  awayScore: '',
  sign,
  method,
  round: method === 'KO_TKO' || method === 'SUBMISSION' ? round : '',
});

/** Bloques de la cartelera, de la estelar a los preliminares tempranos. */
const SEGMENT_RANK: Record<string, number> = { MAIN: 0, PRELIMS: 1, EARLY_PRELIMS: 2 };

/**
 * Peleas en el orden de la cartelera: la estelar arriba; las canceladas, al final. Vale para las de la
 * jornada y para los partidos de la portada; sin peleas, la lista queda igual.
 */
export function sortFightCard<T extends { status?: string | null; fight?: FightInfo | null }>(
  fixtures: T[],
): T[] {
  if (!fixtures.some((f) => f.fight)) return fixtures;
  const rank = (f: T) => [
    f.status === 'CANCELLED' ? 1 : 0,
    SEGMENT_RANK[f.fight?.segment ?? ''] ?? 3,
    f.fight?.order ?? 99,
  ];
  return [...fixtures].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
}

/** Elige un signo 1X2 sin marcador: se descarta el que hubiera. */
export const withSign = (sign: MatchSign): DraftPrediction => ({
  homeScore: '',
  awayScore: '',
  sign,
});

/** Goles que se pueden predecir para un equipo. */
export const MAX_PICKED_GOALS = 20;

/**
 * Suma o quita un gol a un equipo en el marcador pronosticado. Sin marcador, el primer toque lo crea: «+»
 * pone 1-0 y «−» un 0-0. El signo sale del marcador.
 */
export function withGoal(
  prediction: DraftPrediction,
  side: 'home' | 'away',
  delta: 1 | -1,
): DraftPrediction {
  const goals = {
    home: Number(prediction.homeScore || 0),
    away: Number(prediction.awayScore || 0),
  };
  goals[side] = Math.min(MAX_PICKED_GOALS, Math.max(0, goals[side] + delta));
  const { home, away } = goals;
  return {
    homeScore: String(home),
    awayScore: String(away),
    sign: home > away ? '1' : home === away ? 'X' : '2',
  };
}

/** Sets que puede ganar quien pierde: 0 o 1 al mejor de tres; 0, 1 o 2 al mejor de cinco. */
export const tennisLoserSets = (setsToWin: number): number[] =>
  Array.from({ length: Math.max(0, setsToWin) }, (_, sets) => sets);

/**
 * Tenis: gana `sign` y, si se eligen, con estos sets para el que pierde (3-1 es `loserSets` 1).
 * Sin sets queda solo el ganador.
 */
export function tennisPick(
  sign: '1' | '2',
  setsToWin: number,
  loserSets: number | null,
): DraftPrediction {
  if (loserSets == null) return withSign(sign);
  const winner = String(setsToWin);
  const loser = String(loserSets);
  return sign === '1'
    ? { homeScore: winner, awayScore: loser, sign }
    : { homeScore: loser, awayScore: winner, sign };
}

/** Sets del que pierde en un pronóstico de tenis, o null si solo tiene ganador. */
export function tennisPickedLoserSets(prediction: DraftPrediction): number | null {
  if (prediction.homeScore === '' || prediction.awayScore === '') return null;
  return Math.min(Number(prediction.homeScore), Number(prediction.awayScore));
}

/** Ganador de un pronóstico de tenis: el signo o, si solo hay sets, quien tiene más. */
export function tennisPickedSign(prediction: DraftPrediction): '1' | '2' | null {
  if (prediction.sign === '1' || prediction.sign === '2') return prediction.sign;
  if (prediction.homeScore === '' || prediction.awayScore === '') return null;
  const home = Number(prediction.homeScore);
  const away = Number(prediction.awayScore);
  return home > away ? '1' : away > home ? '2' : null;
}

/** Está completa: un marcador a medias no se puede enviar. */
const isSendable = (pred: DraftPrediction): boolean =>
  hasPrediction(pred) && (pred.homeScore === '') === (pred.awayScore === '');

/** Predicciones del borrador que faltan por enviar, sean de la jornada que sean. */
export const unsentCount = (draft: Draft): number => unsentIds(draft).length;

/** Partidos del borrador cuya predicción aún no ha confirmado el servidor. */
export const unsentIds = (draft: Draft): string[] =>
  Object.keys(draft).filter((id) => isSendable(draft[id]));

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

/** Partido que aún se puede pronosticar y no tiene pronóstico. */
export const isPendingFixture = (
  fixture: MatchdayFixture,
  predictions: Draft,
  leagueLocked: boolean,
) => !fixture.locked && !leagueLocked && !hasPrediction(predictions[fixture.matchId]);

export function filterFixtures(
  fixtures: MatchdayFixture[],
  filter: StatusFilter,
  predictions: Draft,
  leagueLocked: boolean,
): MatchdayFixture[] {
  if (filter === 'PENDING')
    return fixtures.filter((f) => isPendingFixture(f, predictions, leagueLocked));
  if (filter === 'FINISHED') return fixtures.filter((f) => f.finished);
  // Los partidos en juego van primero; el resto conserva su orden.
  const upcoming = fixtures.filter((f) => !f.finished);
  return [
    ...upcoming.filter((f) => isLiveFixture(f)),
    ...upcoming.filter((f) => !isLiveFixture(f)),
  ];
}

/** Día de un partido para agrupar la lista: «Hoy», «Mañana», «Ayer» o «Sábado 2 ene». */
export function matchDayLabel(dateStr: string | null | undefined, now = new Date()): string {
  const date = dateStr ? new Date(dateStr) : null;
  if (!date || Number.isNaN(date.getTime())) return 'Fecha por confirmar';
  const midnight = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((midnight(date) - midnight(now)) / 86_400_000);
  const near = { '-1': 'Ayer', 0: 'Hoy', 1: 'Mañana' }[days];
  if (near) return near;
  const weekday = date.toLocaleDateString('es-ES', { weekday: 'long' });
  const day = date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${day}`;
}

/** Hora de un partido, «18:00». */
export function matchTime(dateStr: string | null | undefined): string {
  const date = dateStr ? new Date(dateStr) : null;
  return !date || Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

/** Fecha corta de un partido: «sáb 12 oct, 18:00». Sin fecha válida, devuelve `missing`. */
export function formatMatchDate(
  dateStr: string | null | undefined,
  missing = 'Fecha por confirmar',
): string {
  if (!dateStr) return missing;
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return missing;
  return date.toLocaleDateString('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Superviviente: equipos ya elegidos en otras jornadas (no se pueden repetir), con la jornada en
 * que se usaron. La elección de la jornada abierta se puede cambiar, así que no cuenta. Lo del borrador
 * (`draft`) manda sobre lo del servidor en los partidos abiertos de `fixtures`: sin red aún no lo sabe.
 */
export function survivorUsedTeams(
  status: SurvivorStatus | null | undefined,
  activeRound: string | null,
  fixtures: MatchdayFixture[] = [],
  draft: Draft = {},
): Map<number, string> {
  const changed = new Set(
    fixtures.filter((f) => !f.locked && draft[f.matchId]).map((f) => f.matchId),
  );
  const used = new Map<number, string>();
  status?.picks.forEach((pick) => {
    if (pick.teamId != null && pick.round !== activeRound && !changed.has(pick.matchId))
      used.set(pick.teamId, pick.round);
  });
  fixtures.forEach((fixture) => {
    const sign = changed.has(fixture.matchId) && draft[fixture.matchId].sign;
    const teamId = sign === '1' ? fixture.homeTeamId : sign === '2' ? fixture.awayTeamId : null;
    const round = roundLabelFor(fixture);
    if (teamId != null && round !== activeRound) used.set(teamId, round);
  });
  return used;
}
