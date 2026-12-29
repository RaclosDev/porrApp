import type {
  BlindClock,
  BlindLevel,
  PokerSession,
  PokerSettings,
} from '../../services/endpoints/poker';
import { longDay } from '../../utils/format';

const moneyFormat = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const longDateWithYear = new Intl.DateTimeFormat('es-ES', { dateStyle: 'full' });
const shortDateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const shortDateWithYear = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' });
// En es-ES Intl no agrupa los números de cuatro cifras (4233 junto a 65.767); de-DE usa el mismo
// punto de millares y sí los agrupa.
const numberFormat = new Intl.NumberFormat('de-DE');
const percentFormat = new Intl.NumberFormat('es-ES', {
  style: 'percent',
  maximumFractionDigits: 1,
});

const signedMoneyFormat = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  signDisplay: 'exceptZero',
});

/** Junto a las cantidades en euros: PorrApp las apunta, pero no mueve dinero. */
export const MONEY_NOTE =
  'PorrApp solo apunta las cuentas: el dinero lo gestionáis vosotros, fuera de la app.';

export const euros = (cents: number) => moneyFormat.format(cents / 100);
export const signedEuros = (cents: number) => signedMoneyFormat.format(cents / 100);
export const chips = (count: number) => numberFormat.format(count);
/** Para <AnimatedNumber>: mientras cuenta, el valor intermedio llega con decimales. */
export const eurosRounded = (cents: number) => euros(Math.round(cents));
export const chipsRounded = (count: number) => chips(Math.round(count));
export const percent = (value: number) => percentFormat.format(value);
const noon = (date: string) => new Date(`${date}T12:00:00`);
/** El año solo se muestra si no es el actual: la mayoría de timbas son de esta temporada. */
const thisYear = (date: Date) => date.getFullYear() === new Date().getFullYear();
export const tournamentDate = (date: string) => {
  const day = noon(date);
  return thisYear(day) ? longDay(day) : longDateWithYear.format(day);
};
export const upcomingTournamentDate = (date: string) => longDay(noon(date));
/** Fecha del próximo torneo y, si se ha dicho, su hora: «miércoles, 9 de diciembre · 21:00». */
export const upcomingTournamentWhen = ({ date, time }: { date: string; time?: string | null }) =>
  time ? `${upcomingTournamentDate(date)} · ${time}` : upcomingTournamentDate(date);
export const shortDate = (date: string) => {
  const day = noon(date);
  return (thisYear(day) ? shortDateFormat : shortDateWithYear).format(day);
};

/** Quita el cero de delante al escribir detrás de él («020» pasa a «20»). */
export function noLeadingZero(input: HTMLInputElement) {
  if (/^-?0\d/.test(input.value)) input.value = String(input.valueAsNumber);
  return input.valueAsNumber;
}

/** Puntos de la liga con hasta dos decimales: «9», «4,5», «2,25». */
export const pointsText = (points: number) =>
  points.toLocaleString('es-ES', { maximumFractionDigits: 2 });

// En el podio de la liga cuentan los puntos; al lado, las victorias o, si no las hay, los podios.
export const standingLabel = ({
  points,
  wins,
  podiums,
}: {
  points: number;
  wins: number;
  podiums: number;
}) =>
  `${pointsText(points)} ${points === 1 ? 'punto' : 'puntos'} · ` +
  (wins > 0
    ? `${wins} ${wins === 1 ? 'victoria' : 'victorias'}`
    : `${podiums} ${podiums === 1 ? 'podio' : 'podios'}`);

export const defaultSettings: PokerSettings = {
  buyInCents: 0,
  startingChips: 10000,
  rebuy: null,
  addOn: null,
  prizeShares: [60, 30, 10],
  prizesByEntries: true,
  levels: [
    { small: 25, big: 50, ante: 0, minutes: 15 },
    { small: 50, big: 100, ante: 0, minutes: 15 },
    { small: 75, big: 150, ante: 0, minutes: 15 },
    { small: 100, big: 200, ante: 0, minutes: 15 },
    { small: 150, big: 300, ante: 0, minutes: 15 },
    { small: 200, big: 400, ante: 0, minutes: 15 },
    { small: 250, big: 500, ante: 0, minutes: 15 },
    { small: 300, big: 600, ante: 0, minutes: 15 },
    { small: 400, big: 800, ante: 0, minutes: 15 },
    { small: 500, big: 1000, ante: 0, minutes: 15 },
  ],
};

/** Nivel en que se cierra un extra: su corte más los descansos que lo siguen, para comprar en la pausa. */
export function buyUntil(levels: BlindLevel[], throughLevel: number) {
  let end = throughLevel;
  while (end < levels.length && levels[end].big === 0) end++;
  return end;
}

/** Número del nivel de juego: los descansos no cuentan, así que tras «Nivel 2» y el descanso llega «Nivel 3». */
export function playLevelNumber(levels: BlindLevel[], index: number) {
  let count = 0;
  for (let i = 0; i <= index && i < levels.length; i++) if (levels[i].big !== 0) count++;
  return count;
}

/** Cabecera del reloj: «Nivel 3» o, en un descanso, «Tras el nivel 2». */
export function levelHeading(levels: BlindLevel[], index: number) {
  const number = playLevelNumber(levels, index);
  return levels[index]?.big === 0 ? `Tras el nivel ${number}` : `Nivel ${number}`;
}

/** Corte de una compra extra, que se guarda por posición en la lista: «nivel 4 y el descanso». */
export function cutoffText(levels: BlindLevel[], throughLevel: number) {
  const withBreak =
    levels[throughLevel - 1]?.big === 0 || buyUntil(levels, throughLevel) > throughLevel;
  return `nivel ${playLevelNumber(levels, throughLevel - 1)}${withBreak ? ' y el descanso' : ''}`;
}

/** Con el extra activo, deja un descanso justo después de su último nivel para comprar sin prisas. */
export function withBreakAfterCutoff(
  settings: PokerSettings,
  extra: 'rebuy' | 'addOn',
): PokerSettings {
  const cutoff = settings[extra]?.throughLevel;
  const next = cutoff === undefined ? undefined : settings.levels[cutoff];
  // Si el corte cae en un descanso, o ya le sigue uno, ya hay pausa para comprar.
  if (cutoff === undefined || !next || next.big === 0 || settings.levels[cutoff - 1]?.big === 0) {
    return settings;
  }
  const shift = (other: PokerSettings['rebuy']) =>
    other && other.throughLevel > cutoff
      ? { ...other, throughLevel: other.throughLevel + 1 }
      : other;
  return {
    ...settings,
    levels: [
      ...settings.levels.slice(0, cutoff),
      { minutes: 10, small: 0, big: 0, ante: 0 },
      ...settings.levels.slice(cutoff),
    ],
    rebuy: extra === 'rebuy' ? settings.rebuy : shift(settings.rebuy),
    addOn: extra === 'addOn' ? settings.addOn : shift(settings.addOn),
  };
}

export function clockAt(clock: BlindClock, levels: BlindLevel[], now: number): BlindClock {
  if (clock.endsAt === null) return clock;
  let deadline = clock.endsAt;
  let level = clock.level;
  while (deadline <= now && level + 1 < levels.length) {
    level += 1;
    deadline += levels[level].minutes * 60_000;
  }
  return deadline <= now
    ? { level, endsAt: null, remainingMs: 0 }
    : { level, endsAt: deadline, remainingMs: deadline - now };
}

export function timeLabel(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export interface Payment {
  /** `null`: se repartió más que el bote y ese premio no lo cubre nadie. */
  fromId: number | null;
  from: string;
  /** `null`: lo paga al sobrante, el dinero del bote que no se llevó nadie. */
  toId: number | null;
  to: string;
  cents: number;
}

/** Pagos mínimos para saldar un torneo: quien perdió dinero paga a quien lo ganó. */
export function settlements(results: PokerSession['results']): Payment[] {
  const nets = results
    .map((result) => ({
      id: result.playerId,
      name: result.name,
      cents: result.prizeCents - result.paidCents,
    }))
    .filter((net) => net.cents !== 0);
  const debtors = nets.filter((net) => net.cents < 0).sort((a, b) => a.cents - b.cents);
  const creditors = nets.filter((net) => net.cents > 0).sort((a, b) => b.cents - a.cents);
  const payments: Payment[] = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const cents = Math.min(-debtors[d].cents, creditors[c].cents);
    payments.push({
      fromId: debtors[d].id,
      from: debtors[d].name,
      toId: creditors[c].id,
      to: creditors[c].name,
      cents,
    });
    debtors[d].cents += cents;
    creditors[c].cents -= cents;
    if (debtors[d].cents === 0) d += 1;
    if (creditors[c].cents === 0) c += 1;
  }
  // Lo que aún deben, con los premios ya pagados, es el sobrante: también se entrega, para cuadrar.
  for (const debtor of debtors.slice(d)) {
    if (debtor.cents < 0) {
      payments.push({
        fromId: debtor.id,
        from: debtor.name,
        toId: null,
        to: 'sobrante',
        cents: -debtor.cents,
      });
    }
  }
  // Y al revés: si se repartió más que el bote, lo que alguien ganó y nadie debe, para que se vea que falta.
  for (const creditor of creditors.slice(c)) {
    if (creditor.cents > 0) {
      payments.push({
        fromId: null,
        from: 'bote',
        toId: creditor.id,
        to: creditor.name,
        cents: creditor.cents,
      });
    }
  }
  return payments;
}

/**
 * Premio de cada jugador con el bote entero: lo que sobró al repartir (la propina que se propone al
 * crupier) se suma en proporción a lo que se llevó cada uno. Es lo que cuentan las estadísticas; el
 * dinero que cambió de manos sigue siendo `prizeCents`.
 */
export function fullPrizes({
  results,
  leftoverCents,
}: {
  results: { playerId: number; prizeCents: number }[];
  leftoverCents?: number;
}) {
  const handed = results.reduce((sum, result) => sum + result.prizeCents, 0);
  const leftover = leftoverCents ?? 0;
  const prizes = new Map(results.map((result) => [result.playerId, result.prizeCents]));
  if (leftover <= 0 || handed <= 0) return prizes;
  // Céntimos enteros: primero la parte entera y los que faltan, a los restos más grandes.
  const shares = results.map((result, index) => {
    const exact = (leftover * result.prizeCents) / handed;
    return { index, whole: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let spare = leftover - shares.reduce((sum, share) => sum + share.whole, 0);
  for (const share of [...shares].sort((a, b) => b.rest - a.rest || a.index - b.index)) {
    if (spare <= 0) break;
    share.whole += 1;
    spare -= 1;
  }
  shares.forEach(({ index, whole }) =>
    prizes.set(results[index].playerId, results[index].prizeCents + whole),
  );
  return prizes;
}

/** Lo que hace falta de la plantilla para llamar a cada uno por su nombre de ahora. */
export type PokerNames = readonly { id: number; name: string }[];

/** Cómo se llama cada uno: su nombre de ahora en la liga o, si ya no está, el de su torneo más reciente. */
function pokerNames(history: PokerSession[], players: PokerNames): PokerNames {
  const names = new Map(players.map(({ id, name }) => [id, name]));
  for (const { playerId, name } of history.flatMap(({ results }) => results)) {
    if (!names.has(playerId)) names.set(playerId, name);
  }
  return [...names].map(([id, name]) => ({ id, name }));
}

/** El último torneo que se cerró: su fecha puede ser anterior a la de otro ya cerrado. */
export function lastClosedSession(sessions: PokerSession[] | undefined): PokerSession | undefined {
  return sessions?.reduce<PokerSession | undefined>(
    (latest, session) =>
      !latest || (session.closedAt ?? 0) > (latest.closedAt ?? 0) ? session : latest,
    undefined,
  );
}

export function pokerStandings(history: PokerSession[], roster: PokerNames = []) {
  const names = new Map(pokerNames(history, roster).map(({ id, name }) => [id, name]));
  const players = new Map<
    number,
    {
      playerId: number;
      name: string;
      /** Puntos de la liga, en centésimas para sumar sin errores de redondeo. */
      hundredths: number;
      played: number;
      rebuys: number;
      addOns: number;
      wins: number;
      podiums: number;
      cashes: number;
      applause: number;
      paid: number;
      prizes: number;
      places: number;
      /** Podios seguidos hasta el último torneo que jugó, y la mejor racha de podios. */
      streak: number;
      bestStreak: number;
    }
  >();
  // El histórico llega del más reciente al más antiguo: las rachas se cuentan en orden cronológico.
  for (const session of [...history].reverse()) {
    const { results } = session;
    const prizes = fullPrizes(session);
    // Aplauso: el primer puesto que se queda sin premio. En un torneo sin premios no hay.
    const paidPlaces = results.filter((result) => result.prizeCents > 0).length;
    for (const result of results) {
      const row = players.get(result.playerId) ?? {
        playerId: result.playerId,
        name: names.get(result.playerId) ?? result.name,
        hundredths: 0,
        played: 0,
        rebuys: 0,
        addOns: 0,
        wins: 0,
        podiums: 0,
        cashes: 0,
        applause: 0,
        paid: 0,
        prizes: 0,
        places: 0,
        streak: 0,
        bestStreak: 0,
      };
      row.played += 1;
      row.hundredths += Math.round((result.points ?? 0) * 100);
      row.rebuys += result.rebuys;
      row.addOns += result.addOns;
      row.wins += Number(result.place === 1);
      row.podiums += Number(result.place <= 3);
      row.cashes += Number(result.prizeCents > 0);
      row.applause += Number(
        paidPlaces > 0 && result.place === paidPlaces + 1 && result.prizeCents === 0,
      );
      row.paid += result.paidCents;
      row.prizes += prizes.get(result.playerId) ?? result.prizeCents;
      row.places += result.place;
      row.streak = result.place <= 3 ? row.streak + 1 : 0;
      row.bestStreak = Math.max(row.bestStreak, row.streak);
      players.set(result.playerId, row);
    }
  }
  const rows = [...players.values()].map(({ hundredths, ...row }) => ({
    ...row,
    points: hundredths / 100,
  }));
  type Row = (typeof rows)[number];
  // Con los mismos puntos va delante quien ha jugado menos torneos: saca más por torneo.
  const byMerit = (a: Row, b: Row) =>
    b.points - a.points ||
    a.played - b.played ||
    b.wins - a.wins ||
    b.podiums - a.podiums ||
    a.places / a.played - b.places / b.played;
  // El nombre solo ordena la lista: quien empata en todo lo demás comparte puesto (1, 1, 3…).
  const sorted = rows.sort((a, b) => byMerit(a, b) || a.name.localeCompare(b.name, 'es'));
  let rank = 0;
  return sorted.map((row, index) => {
    if (index === 0 || byMerit(sorted[index - 1], row) !== 0) rank = index + 1;
    return { ...row, rank };
  });
}

/** Lo que se dice junto al nombre de quien no es un miembro de la liga. */
export const playerNote = ({ guest, left }: { guest: boolean; left?: boolean }) =>
  guest ? 'Invitado' : left ? 'Fuera de la liga' : undefined;

/** Jugadores por torneo: el mismo tope que el servidor. */
const POKER_MAX_ENTRIES = 100;

/** Tope de jugadores por torneo del plan de la liga. */
export function maxEntries(league: { maxEntries?: number }): number {
  return Math.min(league.maxEntries ?? POKER_MAX_ENTRIES, POKER_MAX_ENTRIES);
}

interface HallEntry {
  playerId: number;
  name: string;
  /** El dato que decide el título (para ordenar). */
  value: number;
  /** El dato como se enseña: «7 recompras», «+84 %»… Los trozos se separan con « · ». */
  label: string;
  played: number;
  /** Puesto en el podio: los empates comparten puesto (1, 1, 3…). */
  rank: number;
}

export interface HallTitle {
  id: string;
  name: string;
  /** Una frase corta de qué mide. */
  tagline: string;
  /** Quienes están en el podio (puesto 1 a 3, con los empates). */
  podium: HallEntry[];
}

/** Torneos mínimos para los títulos que son promedios. */
const HALL_MIN_PLAYED = 3;
const HALL_MIN_SHARE = 0.25;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

interface HallPlayer {
  playerId: number;
  name: string;
  played: number;
  wins: number;
  podiums: number;
  applause: number;
  rebuys: number;
  addOns: number;
  bestStreak: number;
  net: number;
  roi: number | null;
  attendance: number;
  /** Podios que cobraron: quedar tercero sin premio para el tercero no cuenta en los títulos. */
  paidPodiums: number;
  paidStreak: number;
  /** Veces último, en torneos de tres jugadores o más: en un mano a mano el segundo no es «el último». */
  lastPlaces: number;
  podiumsAfterRebuy: number;
  biggestPrize: number;
  biggestPrizeDate: string;
}

interface HallDefinition {
  id: string;
  name: string;
  tagline: string;
  /** `null`: no es candidato. */
  value: (player: HallPlayer) => number | null;
  label: (value: number, player: HallPlayer) => string;
  /** Es un promedio: exige un mínimo de torneos jugados. */
  average?: boolean;
}

const HALL_TITLES: HallDefinition[] = [
  {
    id: 'fijo',
    name: 'El Fijo',
    tagline: 'Más torneos jugados',
    value: (p) => p.played,
    label: (v) => plural(v, 'torneo', 'torneos'),
  },
  {
    id: 'buffett',
    name: 'Warren Buffett',
    tagline: 'Mejor ROI: lo que gana por cada euro que pone',
    value: (p) => p.roi,
    label: (v) => `ROI +${Math.round(v * 100)} %`,
    average: true,
  },
  {
    id: 'llamas',
    name: 'En llamas',
    tagline: 'Racha más larga de podios con premio seguidos',
    value: (p) => p.paidStreak,
    label: (v) => `${v} ${v === 1 ? 'seguido' : 'seguidos'}`,
  },
  {
    id: 'burbuja',
    name: 'Tan cerca, tan lejos',
    tagline: 'Más veces eliminado justo antes de los premios',
    value: (p) => p.applause,
    label: (v) => plural(v, 'vez', 'veces'),
  },
  {
    id: 'medallero',
    name: 'Medallero',
    tagline: 'Más podios con premio',
    value: (p) => p.paidPodiums,
    label: (v) => plural(v, 'podio', 'podios'),
  },
  {
    id: 'fenix',
    name: 'El Ave Fénix',
    tagline: 'Más recompras: nunca pierde la esperanza',
    value: (p) => p.rebuys,
    label: (v) => plural(v, 'recompra', 'recompras'),
  },
  {
    id: 'bolsillo',
    name: 'Bolsillo sin fondo',
    tagline: 'Más add-ons',
    value: (p) => p.addOns,
    label: (v) => plural(v, 'add-on', 'add-ons'),
  },
  {
    id: 'capo',
    name: 'El Capo',
    tagline: 'Más victorias',
    value: (p) => p.wins,
    label: (v) => plural(v, 'victoria', 'victorias'),
  },
  {
    id: 'banca',
    name: 'La Banca',
    tagline: 'Más dinero ganado en total',
    value: (p) => p.net,
    label: (v) => signedEuros(v),
  },
  {
    id: 'lazaro',
    name: 'Lázaro',
    tagline: 'Más podios con premio tras recomprar: muerto y resucitado',
    value: (p) => p.podiumsAfterRebuy,
    label: (v) => plural(v, 'podio', 'podios'),
  },
  {
    id: 'pelotazo',
    name: 'El Pelotazo',
    tagline: 'Mayor premio en un solo torneo',
    value: (p) => p.biggestPrize,
    label: (v, p) => `${euros(v)} · ${shortDate(p.biggestPrizeDate)}`,
  },
  {
    id: 'ironman',
    name: 'El Inevitable',
    tagline: 'Más torneos seguidos sin faltar a ninguno',
    value: (p) => p.attendance,
    label: (v) => `${v} ${v === 1 ? 'seguido' : 'seguidos'}`,
  },
  {
    id: 'pupas',
    name: 'El Pupas',
    tagline: 'Más veces último',
    value: (p) => p.lastPlaces,
    label: (v) => plural(v, 'vez', 'veces'),
  },
];

/**
 * Hall of Fame: un podio por título con lo que ya cuenta `pokerStandings` y algunos datos más.
 * `season` limita el histórico a los torneos de ese año. Un título sin al menos dos candidatos con
 * dato mayor que cero no sale, y los promedios exigen 3 torneos y el 25 % de los de la liga.
 */
export function pokerHallOfFame(
  history: PokerSession[],
  { season = null, players: roster = [] }: { season?: number | null; players?: PokerNames } = {},
): HallTitle[] {
  const sessions =
    season === null
      ? history
      : history.filter((session) => new Date(`${session.date}T12:00:00`).getFullYear() === season);
  if (sessions.length === 0) return [];
  const chronological = [...sessions].reverse();
  const extras = new Map<
    number,
    Pick<
      HallPlayer,
      | 'attendance'
      | 'paidPodiums'
      | 'paidStreak'
      | 'lastPlaces'
      | 'podiumsAfterRebuy'
      | 'biggestPrize'
      | 'biggestPrizeDate'
    > & {
      run: number;
      podiumRun: number;
    }
  >();
  chronological.forEach((session) => {
    const prizes = fullPrizes(session);
    const present = new Set(session.results.map((result) => result.playerId));
    const lastPlace =
      session.results.length >= 3 ? Math.max(...session.results.map((result) => result.place)) : 0;
    // Quien no está en este torneo pierde la racha de asistencia.
    for (const [playerId, extra] of extras) if (!present.has(playerId)) extra.run = 0;
    for (const result of session.results) {
      const extra = extras.get(result.playerId) ?? {
        attendance: 0,
        paidPodiums: 0,
        paidStreak: 0,
        lastPlaces: 0,
        podiumsAfterRebuy: 0,
        biggestPrize: 0,
        biggestPrizeDate: session.date,
        run: 0,
        podiumRun: 0,
      };
      extra.run += 1;
      extra.attendance = Math.max(extra.attendance, extra.run);
      extra.lastPlaces += Number(result.place === lastPlace);
      const prize = prizes.get(result.playerId) ?? result.prizeCents;
      // Solo cuenta el podio que cobra: un tercero sin premio para el tercero no suma.
      const paidPodium = result.place <= 3 && prize > 0;
      extra.paidPodiums += Number(paidPodium);
      extra.podiumRun = paidPodium ? extra.podiumRun + 1 : 0;
      extra.paidStreak = Math.max(extra.paidStreak, extra.podiumRun);
      if (paidPodium && result.rebuys > 0) extra.podiumsAfterRebuy += 1;
      if (prize > extra.biggestPrize) {
        extra.biggestPrize = prize;
        extra.biggestPrizeDate = session.date;
      }
      extras.set(result.playerId, extra);
    }
  });
  const players: HallPlayer[] = pokerStandings(sessions, pokerNames(history, roster)).map((row) => {
    const net = row.prizes - row.paid;
    const extra = extras.get(row.playerId);
    return {
      ...row,
      net,
      roi: row.paid > 0 ? net / row.paid : null,
      attendance: extra?.attendance ?? 0,
      paidPodiums: extra?.paidPodiums ?? 0,
      paidStreak: extra?.paidStreak ?? 0,
      lastPlaces: extra?.lastPlaces ?? 0,
      podiumsAfterRebuy: extra?.podiumsAfterRebuy ?? 0,
      biggestPrize: extra?.biggestPrize ?? 0,
      biggestPrizeDate: extra?.biggestPrizeDate ?? sessions[0].date,
    };
  });
  const minPlayed = Math.max(HALL_MIN_PLAYED, Math.ceil(sessions.length * HALL_MIN_SHARE));
  const titles: HallTitle[] = [];
  for (const definition of HALL_TITLES) {
    const candidates = players
      .filter((player) => !definition.average || player.played >= minPlayed)
      .flatMap((player) => {
        const value = definition.value(player);
        return value !== null && value > 0 ? [{ player, value }] : [];
      });
    if (candidates.length < 2) continue;
    // Gana el dato mayor; con el mismo dato, quien ha jugado menos torneos.
    const sorted = candidates.sort(
      (a, b) =>
        b.value - a.value ||
        a.player.played - b.player.played ||
        a.player.name.localeCompare(b.player.name, 'es'),
    );
    let rank = 0;
    const podium = sorted
      .map(({ player, value }, index) => {
        const previous = sorted[index - 1];
        if (!previous || previous.value !== value || previous.player.played !== player.played) {
          rank = index + 1;
        }
        return {
          playerId: player.playerId,
          name: player.name,
          value,
          label: definition.label(value, player),
          played: player.played,
          rank,
        };
      })
      .filter((entry) => entry.rank <= 3);
    titles.push({
      id: definition.id,
      name: definition.name,
      tagline: definition.tagline,
      podium,
    });
  }
  return titles;
}

/** Los títulos que tiene ahora un jugador: los que encabeza (o comparte la cabeza). */
export const pokerTitlesOf = (titles: HallTitle[], playerId: number) =>
  titles
    .filter((title) =>
      title.podium.some((entry) => entry.playerId === playerId && entry.rank === 1),
    )
    .map(({ id, name }) => ({ id, name }));
