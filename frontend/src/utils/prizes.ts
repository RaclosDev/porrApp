/**
 * Calculadora de premios de una porra: reparte el bote con la configuración de la liga y los puntos de su
 * clasificación. Todo en céntimos enteros, y lo repartido suma siempre el bote. Sin React ni red.
 */
import type {
  GroupMember,
  MatchdayPoints,
  ParticipantScore,
  PoolFormat,
  SeasonPhase,
} from '../types/api';
import type { CashMove, PaidTerms, PrizeLeaver, PrizesConfig } from '../services/endpoints/prizes';
import { walletCents } from './walletCents';

export interface PrizePlayer {
  /** `u` + id de usuario o, sin cuenta, `p` + id de su predicción. */
  key: string;
  name: string;
  userId: number | null;
  avatarUrl: string | null;
  predictionId: number | null;
  total: number;
  /** Cuándo entró en la liga; sin él, no se sabe. */
  joinedAt?: string | null;
  /** Tiene la cuota pendiente desde entonces: solo juega los pagos que ya habían acabado. */
  unpaidSince?: string | null;
  /** De un último pago que duró poco: cuándo se marcó y desde cuándo estaba sin pagar antes. */
  paidSince?: string | null;
  unpaidBefore?: string | null;
  /** Solo en quien se fue de la liga: sus puntos de lo que ya había acabado. Ver `PrizeLeaver`. */
  points?: Record<string, number>;
}

/** `done`: ya no cambia; `live`: se está jugando y el premio es provisional; `upcoming`: sin empezar. */
type PrizeStatus = 'done' | 'live' | 'upcoming';

interface Winner {
  player: PrizePlayer;
  /** El puesto que enseña la clasificación: los empatados lo comparten y el siguiente es el consecutivo. */
  place: number;
  points: number;
  cents: number;
}

export interface PrizeRound {
  label: string;
  status: PrizeStatus;
  cents: number;
  winners: Winner[];
}

export interface PrizePeriod {
  /** Primera jornada que cubre el pago; vacío si la liga no va por jornadas. */
  key: string;
  status: PrizeStatus;
  /** Terminado y sin más jornadas que se le puedan sumar: cambiar los ajustes ya no lo toca. */
  closed: boolean;
  /** Lleva la jornada en curso según el servidor, que no cuenta adelantados ni aplazados. */
  current: boolean;
  /** Se jugó entero antes de tiempo y se guardó aparte: no dice por dónde va la liga. */
  apart: boolean;
  /** Sale del saldo de cada uno; si no, se pagó aparte. */
  fromWallet: boolean;
  /** Lo que ha puesto cada uno en él. */
  feeCents: number;
  /** Jornadas que cubre; vacío si la liga no va por jornadas. */
  labels: string[];
  players: PrizePlayer[];
  /** Quién puede jugarlo: todos menos quien entró en la liga con el pago ya acabado. */
  eligible: PrizePlayer[];
  potCents: number;
  /** Premio de cada jornada; vacío si todo se reparte al acabar. */
  rounds: PrizeRound[];
  /** Premio al acabar el pago, por los puntos sumados en él; null si todo va por jornadas. */
  final: PrizeRound | null;
}

export interface PrizeBalance {
  player: PrizePlayer;
  /** Lo que ha puesto en los pagos ya empezados. */
  paidCents: number;
  /** Lo ganado que ya no cambia. */
  wonCents: number;
  /** Lo que ganaría si lo que se está jugando acabase así. */
  liveCents: number;
}

/** Reparte `cents` en `parts` partes iguales; los céntimos que sobran, de uno en uno a las primeras. */
export function splitEven(cents: number, parts: number): number[] {
  const base = Math.floor(cents / parts);
  const rest = cents - base * parts;
  return Array.from({ length: parts }, (_, index) => base + (index < rest ? 1 : 0));
}

/** Premio de cada puesto; con menos gente que puestos, lo que queda libre se reparte entre los demás. */
function placePrizes(cents: number, shares: number[], players: number): number[] {
  const used = shares.slice(0, players);
  const total = used.reduce((sum, share) => sum + share, 0);
  if (!total) return [];
  const prizes = used.map((share) => Math.floor((cents * share) / total));
  prizes[0] += cents - prizes.reduce((sum, prize) => sum + prize, 0);
  return prizes;
}

/** «u9» antes que «u10». */
const byKey = (a: string, b: string) => a.length - b.length || (a < b ? -1 : 1);

/** Quién cobra: los empatados se reparten a partes iguales los premios de los puestos que ocupan. */
export function winnersOf(
  players: PrizePlayer[],
  pointsOf: (player: PrizePlayer) => number,
  cents: number,
  shares: number[],
): Winner[] {
  const prizes = placePrizes(cents, shares, players.length);
  const sorted = players
    .map((player) => ({ player, points: pointsOf(player) }))
    // Entre empatados, siempre el mismo orden: el céntimo suelto no puede cambiar de dueño con el ranking.
    .sort((a, b) => b.points - a.points || byKey(a.player.key, b.player.key));
  const winners: Winner[] = [];
  for (let start = 0, place = 1; start < prizes.length; place += 1) {
    const tied = sorted.filter((row) => row.points === sorted[start].points);
    const together = prizes
      .slice(start, start + tied.length)
      .reduce((sum, prize) => sum + prize, 0);
    splitEven(together, tied.length).forEach((share, index) => {
      if (share > 0) winners.push({ ...tied[index], place, cents: share });
    });
    start += tied.length;
  }
  return winners;
}

/** Jornadas que pueden tener premio propio: las de una liga que puntúa partido a partido. */
export function prizeRounds(
  matchdays: MatchdayPoints[],
  poolFormat: PoolFormat | null | undefined,
  seasonPhases: SeasonPhase[] = [],
): MatchdayPoints[] {
  if (poolFormat === 'MATCH_DAY') return matchdays;
  // En la temporada completa las eliminatorias no puntúan partido a partido: solo cuentan sus jornadas.
  if (poolFormat === 'SEASON' && seasonPhases.includes('MATCHDAYS')) {
    return matchdays.filter((matchday) => /^(jornada|semana) \d+$/i.test(matchday.label));
  }
  return [];
}

export function prizePlayers(
  rows: ParticipantScore[],
  members: Pick<
    GroupMember,
    'userId' | 'joinedAt' | 'unpaidSince' | 'paidSince' | 'unpaidBefore'
  >[] = [],
  leavers: PrizeLeaver[] = [],
): PrizePlayer[] {
  const byUser = new Map(members.map((member) => [member.userId, member]));
  const memberOf = (row: ParticipantScore) =>
    row.userId != null ? byUser.get(row.userId) : undefined;
  const current: PrizePlayer[] = rows
    .filter((row) => !row.pending || memberOf(row)?.unpaidSince)
    .map((row) => ({
      key: row.userId != null ? `u${row.userId}` : `p${row.id}`,
      name: row.name || 'Anónimo',
      userId: row.userId,
      avatarUrl: row.avatarUrl,
      predictionId: row.id ?? null,
      total: row.total || 0,
      joinedAt: memberOf(row)?.joinedAt,
      ...(row.pending && {
        unpaidSince: memberOf(row)?.unpaidSince,
        paidSince: memberOf(row)?.paidSince,
        unpaidBefore: memberOf(row)?.unpaidBefore,
      }),
    }));
  const gone = leavers.map((leaver) => {
    // Si ha vuelto a entrar, «Todo» los junta: sale como ahora.
    const back = current.find((player) => player.key === leaver.key);
    return {
      ...leaver,
      name: back?.name ?? leaver.name,
      userId: back?.userId ?? null,
      avatarUrl: back?.avatarUrl ?? null,
      predictionId: null,
      total: leaver.points[''] ?? 0,
    };
  });
  return [...current, ...gone];
}

function roundStatus(matchday: MatchdayPoints, now: number): PrizeStatus {
  if (matchday.finished) return 'done';
  return matchday.date && Date.parse(matchday.date) <= now ? 'live' : 'upcoming';
}

const roundPoints = (matchday: MatchdayPoints, player: PrizePlayer) =>
  Number(
    player.points
      ? player.points[matchday.label]
      : matchday.pointsByPrediction?.[String(player.predictionId)],
  ) || 0;

/** Sin un solo punto y sin acabar, no hay a quién darle el premio provisional. */
function award(
  label: string,
  status: PrizeStatus,
  cents: number,
  players: PrizePlayer[],
  pointsOf: (player: PrizePlayer) => number,
  shares: number[],
): PrizeRound {
  const scored = players.some((player) => pointsOf(player) > 0);
  const decided = status === 'done' || (status === 'live' && scored);
  return {
    label,
    status,
    cents,
    winners: decided && players.length ? winnersOf(players, pointsOf, cents, shares) : [],
  };
}

type Terms = Omit<PaidTerms, 'from' | 'through'>;

export interface PrizeInput {
  config: PrizesConfig;
  /** Las de `prizeRounds`; vacío si la liga no va por jornadas. */
  rounds: MatchdayPoints[];
  players: PrizePlayer[];
  /** La liga ha terminado. */
  ended: boolean;
  /** Todas las jornadas de la competición, también las que no llevan premio; sin ellas no se sabe cuándo acabó. */
  calendar?: MatchdayPoints[];
  /** Dinero apuntado en los saldos; solo cuenta si la liga se paga por jornadas. */
  moves?: CashMove[];
  now?: number;
}

/** Quién no pone dinero en el pago que empieza en `key`: la última lista guardada hasta él. */
export function excludedAt(
  config: PrizesConfig,
  rounds: MatchdayPoints[],
  key: string,
): Set<string> {
  const lists = config.excluded ?? {};
  if (!key) return new Set(lists['']);
  const until = rounds.findIndex((round) => round.label === key);
  for (let index = until; index >= 0; index--) {
    const list = lists[rounds[index].label];
    if (list) return new Set(list);
  }
  return new Set();
}

/** El último partido de esas jornadas, o NaN si no se sabe: `Math.max` con un NaN da NaN. */
const lastMatch = (days: MatchdayPoints[]) =>
  days.length ? Math.max(...days.map((round) => Date.parse(round.endDate ?? ''))) : NaN;

/** Si estaba pagado en `end`. Un último pago que duró poco no vale para lo anterior: pudo ser un toque de más. */
function paidAt({ unpaidSince, paidSince, unpaidBefore }: PrizePlayer, end: number): boolean {
  if (Date.parse(unpaidSince ?? '') <= end) return false;
  if (!paidSince || end >= Date.parse(paidSince)) return true;
  return Boolean(unpaidBefore) && !(Date.parse(unpaidBefore ?? '') <= end);
}

/**
 * Con el pago ya acabado (`end`, su último partido) solo lo juega quien estaba entonces: ni quien entró después
 * sin sumar nada, ni quien ya tenía la cuota pendiente. Sin saber las fechas, cuenta.
 */
const playedThen = (player: PrizePlayer, end: number, points: number) =>
  !(Date.parse(player.joinedAt ?? '') > end && points === 0) && paidAt(player, end);

/** Los pagos de la liga, en orden, con lo que gana cada uno en cada premio. */
export function prizePeriods({
  config,
  rounds,
  players,
  ended,
  calendar = rounds,
  moves = [],
  now = Date.now(),
}: PrizeInput): PrizePeriod[] {
  const indexOf = (label: string | null) => rounds.findIndex((round) => round.label === label);
  const from = Math.max(0, indexOf(config.fromRound));
  const previous = config.previous ?? [];
  // Un pago adelantado que ya se jugó va aparte, con lo que valía; los demás se cuentan como si no estuviera.
  const ahead = previous.filter((terms) => terms.from);
  const earlier = previous.filter((terms) => !terms.from);
  // «Hasta» no recorta un pago anterior al cambio.
  const chosen = indexOf(config.toRound);
  const to = chosen < 0 ? -1 : Math.max(chosen, ...earlier.map(({ through }) => indexOf(through)));
  const end = to >= from ? to : rounds.length - 1;
  const chunks: { chunk: MatchdayPoints[]; terms: Terms; full: boolean; apart?: boolean }[] = [];
  const played = new Set<MatchdayPoints>();
  // Un tramo guardado puede llevar otro dentro: del más corto al más largo, cada jornada va en uno solo.
  const spans = ahead
    .map((terms) => {
      const first = Math.max(0, indexOf(terms.from ?? null));
      return { terms, span: rounds.slice(first, indexOf(terms.through) + 1) };
    })
    .sort((a, b) => a.span.length - b.span.length);
  for (const { terms, span } of spans) {
    const chunk = span.filter((round) => !played.has(round));
    chunk.forEach((round) => played.add(round));
    if (chunk.length) chunks.push({ chunk, terms, full: true, apart: true });
  }
  let rest = rounds.slice(from, end + 1).filter((round) => !played.has(round));
  while (rest.length) {
    const start = rounds.indexOf(rest[0]);
    // Los pagos anteriores al que estaba en curso cuando se cambiaron los ajustes van con lo que valía entonces.
    const paid = earlier.find((terms) => indexOf(terms.through) >= start);
    const terms = paid ?? config;
    const sameTerms = paid
      ? rest.filter((round) => rounds.indexOf(round) <= indexOf(paid.through))
      : rest;
    const chunk = sameTerms.slice(0, terms.roundsPerPayment || undefined);
    const full = Boolean(paid) || to >= from || chunk.length === terms.roundsPerPayment;
    chunks.push({ chunk, terms, full });
    rest = rest.slice(chunk.length);
  }
  chunks.sort((a, b) => rounds.indexOf(a.chunk[0]) - rounds.indexOf(b.chunk[0]));
  if (!chunks.length) {
    chunks.push({ chunk: [], terms: (ended && previous[0]) || config, full: false });
  }

  const wallet = config.wallet;
  const walletFrom = wallet ? Math.max(0, indexOf(wallet.from)) : Infinity;
  const periods: PrizePeriod[] = [];
  for (const { chunk, terms, full, apart = false } of chunks) {
    // Toda la competición: el premio final va por la clasificación general, con pichichi y demás extras.
    const whole =
      !terms.roundsPerPayment &&
      !config.fromRound &&
      !config.toRound &&
      chunk.length === rounds.length;
    const key = chunk[0]?.label ?? '';
    const out = excludedAt(config, rounds, key);
    // Sin jornadas, o con todas, lo que cuenta es la clasificación general.
    const overall = whole || !chunk.length;
    const pointsOf = (player: PrizePlayer) =>
      overall ? player.total : chunk.reduce((sum, round) => sum + roundPoints(round, player), 0);
    const over = overall ? ended : chunk.every((round) => round.finished);
    const end = lastMatch(overall ? calendar : chunk);
    // Quien se fue juega los pagos que ya habían acabado entonces, aunque un aplazado los reabra.
    const ends = overall ? [''] : chunk.map((round) => round.label);
    const playing = players.filter((player) => {
      if (player.points && !ends.every((label) => label in player.points!)) return false;
      return over || player.points
        ? playedThen(player, end, pointsOf(player))
        : !player.unpaidSince;
    });
    // Una vez cada uno: si se fue y ha vuelto, cuenta el de entonces, que va detrás.
    const eligible = [...new Map(playing.map((player) => [player.key, player])).values()];
    const fromWallet = chunk.length > 0 && rounds.indexOf(chunk[0]) >= walletFrom;
    // Lo apuntado con la jornada ya acabada no mete a nadie en su bote.
    const inTime = over ? moves.filter((move) => !(Date.parse(move.at) > end)) : moves;
    const inPlay = eligible.filter(
      (player) =>
        !out.has(player.key) &&
        (!fromWallet ||
          !wallet?.mustHaveFunds ||
          walletCents(wallet, player.key, periods, inTime) >= terms.feeCents),
    );
    const potCents = inPlay.length * terms.feeCents;
    const roundsCents = chunk.length ? Math.floor((potCents * terms.roundPercent) / 100) : 0;
    const finalCents = potCents - roundsCents;
    const each = chunk.length ? splitEven(roundsCents, chunk.length) : [];

    let status: PrizeStatus;
    if (overall) {
      const started = chunk.length
        ? chunk.some((round) => roundStatus(round, now) !== 'upcoming')
        : inPlay.some((player) => player.total > 0);
      status = ended ? 'done' : started ? 'live' : 'upcoming';
    } else if (chunk.every((round) => round.finished)) {
      status = 'done';
    } else {
      status = chunk.some((round) => roundStatus(round, now) !== 'upcoming') ? 'live' : 'upcoming';
    }

    periods.push({
      key,
      status,
      fromWallet,
      closed: status === 'done' && (ended || full),
      current: chunk.some((round) => round.current),
      apart,
      feeCents: terms.feeCents,
      labels: chunk.map((round) => round.label),
      players: inPlay,
      eligible,
      potCents,
      rounds: roundsCents
        ? chunk.map((round, index) =>
            award(
              round.label,
              roundStatus(round, now),
              each[index],
              inPlay,
              (player) => roundPoints(round, player),
              terms.shares,
            ),
          )
        : [],
      final: finalCents ? award('', status, finalCents, inPlay, pointsOf, terms.shares) : null,
    });
  }
  return periods;
}

/** Lo que se elige en los ajustes. «Desde» y «Hasta» van juntos: por separado podrían quedar al revés. */
const FIELDS: (keyof PrizesConfig)[][] = [
  ['feeCents'],
  // Con saldo se paga siempre jornada a jornada: van juntos.
  ['roundsPerPayment', 'wallet'],
  ['roundPercent'],
  ['shares'],
  ['fromRound', 'toRound'],
];

const sameFields = (a: PrizesConfig, b: PrizesConfig, fields: (keyof PrizesConfig)[]) =>
  fields.every((field) => JSON.stringify(a[field] ?? null) === JSON.stringify(b[field] ?? null));

/**
 * Junta mis ajustes con lo que otra persona guardó desde que los abrí (`base`). Si hemos cambiado lo mismo,
 * queda lo suyo y `clash` lo dice. Quién juega no se elige en los ajustes: siempre es lo guardado.
 */
export function mergePrizes(
  base: PrizesConfig | null,
  mine: PrizesConfig,
  theirs: PrizesConfig | null,
): { config: PrizesConfig; clash: boolean } {
  if (!theirs) return { config: mine, clash: base != null };
  const config = { ...theirs };
  let clash = false;
  for (const fields of FIELDS) {
    if (sameFields(mine, theirs, fields) || (base && sameFields(mine, base, fields))) continue;
    if (base && sameFields(theirs, base, fields)) {
      for (const field of fields) Object.assign(config, { [field]: mine[field] });
    } else clash = true;
  }
  // Pagando cada jornada, el premio es siempre el de esa jornada.
  if (config.roundsPerPayment === 1) config.roundPercent = 100;
  return { config, clash };
}

const TERMS: (keyof PrizesConfig)[] = [
  'feeCents',
  'roundsPerPayment',
  'roundPercent',
  'shares',
  'toRound',
];

/**
 * Los pagos que unos ajustes nuevos ya no tocan: los anteriores al que lleva la jornada en curso, aunque
 * esperen un partido aplazado, y los posteriores ya terminados. `last` es el último de los seguidos, y `ahead`
 * los que se adelantaron enteros, con alguno por empezar en medio.
 */
export function keptPeriods(all: PrizePeriod[]) {
  const periods = all.filter((period) => !period.apart);
  const inCourse = periods.findIndex((period) => period.current);
  const base = inCourse < 0 ? currentPeriodIndex(periods) : inCourse;
  const gap = periods.findIndex((period, index) => index >= base && period.status === 'upcoming');
  // Si queda algo por empezar, el que lleva la jornada en curso es el primero que cambia.
  const reach = gap < 0 ? periods.length : inCourse < 0 || periods[base].closed ? gap : base;
  const last = periods
    .slice(0, reach)
    .filter((period, index) => index === base - 1 || (index >= base && period.closed))
    .at(-1);
  return { last, ahead: periods.slice(reach).filter((period) => period.closed) };
}

/**
 * Los ajustes nuevos, apuntando lo que valía hasta ahora para los pagos anteriores: la cuota, el reparto, el
 * tamaño y «Hasta» nuevos valen desde el pago en curso, y «Desde» ya no se mueve. Sin pagos anteriores, valen
 * para todo.
 */
export function withPaidKept(saved: PrizeInput, changed: PrizesConfig): PrizesConfig {
  const { last, ahead } = keptPeriods(prizePeriods(saved));
  const indexOf = (label: string | null) =>
    saved.rounds.findIndex((round) => round.label === label);
  if (!last && !ahead.length) {
    // Al adelantar «Desde», quien no jugaba el primer pago tampoco juega el nuevo primero.
    const [start, oldStart] = [changed.fromRound, saved.config.fromRound].map(
      (label) => saved.rounds[Math.max(0, indexOf(label))]?.label ?? '',
    );
    const out = [...excludedAt(saved.config, saved.rounds, oldStart)];
    return indexOf(start) < indexOf(oldStart) && out.length
      ? { ...changed, excluded: { ...changed.excluded, [start]: out } }
      : changed;
  }
  const next = { ...changed, fromRound: saved.config.fromRound };
  // Un pago con todas las jornadas va por la clasificación general; con otro «Hasta» dejaría de ir.
  if (last?.labels.length === saved.rounds.length) next.toRound = saved.config.toRound;
  if (sameFields(saved.config, next, TERMS)) return next;
  const previous = saved.config.previous ?? [];
  const { feeCents, roundsPerPayment, roundPercent, shares } = saved.config;
  const terms = { feeCents, roundsPerPayment, roundPercent, shares };
  const added: PaidTerms[] = [];
  const through = last?.labels.at(-1) ?? '';
  // Si ya se cambiaron durante este mismo pago, lo de en medio no ha llegado a valer en ninguno anterior.
  if (last && !previous.some((old) => !old.from && indexOf(old.through) >= indexOf(through)))
    added.push({ through, ...terms });
  for (const { labels } of ahead)
    if (!previous.some((old) => !old.from && indexOf(old.through) >= indexOf(labels[0])))
      added.push({ from: labels[0], through: labels.at(-1) ?? '', ...terms });
  return added.length ? { ...next, previous: [...previous, ...added] } : next;
}

/**
 * El pago que enseñará la hoja si se guardan los ajustes `mine`; si es uno que ya no tocan, el siguiente.
 * Los ajustes tienen que ser válidos.
 */
export function previewPeriod(
  input: Omit<PrizeInput, 'config'>,
  saved: PrizesConfig | null,
  mine: PrizesConfig,
): PrizePeriod {
  const { config } = mergePrizes(saved, mine, saved);
  const before = saved && { ...input, config: saved };
  const periods = prizePeriods({
    ...input,
    config: before ? withPaidKept(before, config) : config,
  });
  const index = currentPeriodIndex(periods);
  const kept = before && keptPeriods(prizePeriods(before)).last;
  const following = periods.slice(index + 1).find((period) => !period.closed);
  return (periods[index].key === kept?.key && following) || periods[index];
}

/**
 * Pone o quita del pago `period` a quien esté en `toggled`; los demás se quedan como estén guardados. Null si
 * lo guardado ya no tiene ese pago o si no quedaría nadie en él.
 */
export function togglePrizePlayers(
  input: PrizeInput,
  period: PrizePeriod,
  toggled: string[],
): PrizesConfig | null {
  const periods = prizePeriods(input);
  const current = periods.find((item) => item.key === period.key);
  if (current?.labels.join('\n') !== period.labels.join('\n')) return null;
  const out = excludedAt(input.config, input.rounds, period.key);
  for (const key of toggled) if (!out.delete(key)) out.add(key);
  if (current.eligible.every((player) => out.has(player.key))) return null;
  const excluded: Record<string, string[]> = {
    ...input.config.excluded,
    [period.key]: [...out],
  };
  // El cambio vale para los siguientes, pero no para uno adelantado que ya se cerró: ese guarda su lista, y la
  // nueva sigue en la jornada que va detrás.
  const start = input.rounds.findIndex((round) => round.label === period.key);
  input.rounds.forEach(({ label }, index) => {
    if (current.closed || index <= start) return;
    if (!periods.some((item) => item.closed && item.key === label)) return;
    const now = [...excludedAt({ ...input.config, excluded }, input.rounds, label)];
    excluded[label] = [...excludedAt(input.config, input.rounds, label)];
    const after = input.rounds[index + 1]?.label;
    if (after) excluded[after] ??= now;
  });
  return { ...input.config, excluded };
}

/**
 * El pago que interesa abrir: el último que ha empezado. Uno viejo con un partido aplazado no lo retiene, y
 * uno recién acabado sigue a la vista hasta que empieza el siguiente. Uno adelantado no quita el sitio al que está en curso.
 */
export function currentPeriodIndex(all: PrizePeriod[]): number {
  const periods = all.filter((period) => !period.apart);
  const last = periods.map((period) => period.status !== 'upcoming').lastIndexOf(true);
  const inCourse = periods.findIndex((period) => period.current);
  if (last < 0) return Math.max(0, all.indexOf(periods[0]));
  const ahead =
    periods[last].status === 'live' ||
    periods.slice(Math.max(inCourse, 0), last).some((period) => period.status === 'upcoming');
  return all.indexOf(periods[ahead && inCourse >= 0 ? Math.min(inCourse, last) : last]);
}

/** Lo que lleva cada uno en los pagos dados, de quien más gana a quien menos. */
export function prizeBalances(periods: PrizePeriod[]): PrizeBalance[] {
  const balances = new Map<string, PrizeBalance>();
  for (const period of periods) {
    if (period.status === 'upcoming') continue;
    for (const player of period.players) {
      const balance = balances.get(player.key) ?? {
        player,
        paidCents: 0,
        wonCents: 0,
        liveCents: 0,
      };
      balance.paidCents += period.feeCents;
      balances.set(player.key, balance);
    }
    for (const prize of [...period.rounds, ...(period.final ? [period.final] : [])]) {
      for (const winner of prize.winners) {
        const balance = balances.get(winner.player.key);
        if (!balance) continue;
        if (prize.status === 'done') balance.wonCents += winner.cents;
        else balance.liveCents += winner.cents;
      }
    }
  }
  return [...balances.values()].sort(
    (a, b) =>
      b.wonCents + b.liveCents - (a.wonCents + a.liveCents) ||
      b.wonCents - a.wonCents ||
      a.player.name.localeCompare(b.player.name, 'es'),
  );
}

/** «5», «5,50» o «5.5» en céntimos; null si no es una cantidad. */
export function parseEuros(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}
