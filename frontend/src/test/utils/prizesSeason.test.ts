import { expect, it } from 'vitest';
import type { MatchdayPoints } from '../../types/api';
import type { PrizesConfig } from '../../services/endpoints/prizes';
import {
  mergePrizes,
  prizeBalances,
  prizePeriods,
  togglePrizePlayers,
  withPaidKept,
  type PrizePeriod,
  type PrizePlayer,
} from '../../utils/prizes';

/** Azar con semilla: una temporada que falla se repite igual. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    int,
    chance: (odds: number) => next() < odds,
    pick: <T>(list: T[]) => list[int(0, list.length - 1)],
  };
}
type Random = ReturnType<typeof random>;

const DAY = 86_400_000;
const START = Date.parse('2026-08-01T18:00:00Z');
const at = (day: number) => START + day * DAY;
const iso = (day: number) => new Date(at(day)).toISOString();

/** Una jornada por semana, en el día 7·i; las adelantadas se juegan antes y las aplazadas, después. */
interface Day {
  label: string;
  starts: number;
  ends: number;
  postponed: boolean;
  points: Record<string, number>;
}

function calendar(rnd: Random, count: number, moved: boolean): Day[] {
  return Array.from({ length: count }, (_, i) => {
    const postponed = moved && i < count - 3 && rnd.chance(0.12);
    const early = moved && !postponed && i > 3 && i < count - 3 && rnd.chance(0.08);
    const starts = early ? 7 * rnd.int(i - 3, i - 1) + 3 : 7 * i;
    return {
      label: `Jornada ${i + 1}`,
      starts,
      ends: postponed ? 7 * rnd.int(i + 2, count - 1) + 3 : starts + 2,
      postponed,
      points: Object.fromEntries(
        Array.from({ length: 12 }, (__, id) => [id + 1, rnd.chance(0.2) ? 0 : rnd.int(0, 5)]),
      ),
    };
  });
}

function roundsOn(days: Day[], today: number): MatchdayPoints[] {
  const done = days.map((day) => day.ends < today);
  const onTime = days.findIndex((day, i) => !done[i] && !(day.postponed && today > day.starts + 2));
  const left = done.indexOf(false);
  const current = onTime >= 0 ? onTime : left >= 0 ? left : days.length - 1;
  return days.map((day, i) => ({
    label: day.label,
    date: iso(day.starts),
    endDate: iso(day.ends),
    finished: done[i],
    current: i === current,
    matchCount: 10,
    pointsByPrediction: day.starts <= today ? day.points : {},
  }));
}

const newPlayer = (id: number, day: number): PrizePlayer => ({
  key: `u${id}`,
  name: `Jugador ${id}`,
  userId: id,
  avatarUrl: null,
  predictionId: id,
  total: 0,
  joinedAt: iso(day),
});

const SHARES = [[100], [70, 30], [60, 30, 10], [34, 33, 33], [1, 99]];
const newTerms = (rnd: Random) => {
  const roundsPerPayment = rnd.pick([null, 1, 1, 2, 3, 5, 7]);
  return {
    feeCents: rnd.pick([1, 33, 100, 500, 777, 1_000_000]),
    roundsPerPayment,
    roundPercent: roundsPerPayment === 1 ? 100 : rnd.pick([0, 33, 50, 99, 100]),
    shares: rnd.pick(SHARES),
  };
};

const paidOut = (period: PrizePeriod) =>
  [...period.rounds, ...(period.final ? [period.final] : [])].flatMap((prize) => prize.winners);

/** Lo que no puede cambiar en un pago cerrado: sus jornadas, quién lo jugó y qué cobró cada uno. */
const frozen = (period: PrizePeriod) =>
  JSON.stringify([
    period.labels,
    period.feeCents,
    period.players.map((player) => player.key).sort(),
    paidOut(period)
      .map((winner) => `${winner.player.key}:${winner.place}:${winner.cents}`)
      .sort(),
  ]);

const same = (actual: unknown, expected: unknown, where: string) => {
  if (actual !== expected) throw new Error(`${where}: sale ${actual} y tenía que ser ${expected}`);
};
const add = (list: number[]) => list.reduce((total, item) => total + item, 0);

/** Las cuentas que tienen que salir siempre, sea cual sea la temporada y los ajustes. */
function checkMoney(periods: PrizePeriod[], where: string) {
  const labels = periods.flatMap((period) => period.labels);
  same(new Set(labels).size, labels.length, `${where}: jornada cobrada dos veces`);
  for (const period of periods) {
    const prizes = [...period.rounds, ...(period.final ? [period.final] : [])];
    same(add(prizes.map((prize) => prize.cents)), period.potCents, `${where}: premios y bote`);
    same(period.potCents, period.players.length * period.feeCents, `${where}: bote`);
    for (const prize of prizes)
      if (prize.winners.length || (prize.status === 'done' && period.players.length))
        same(add(prize.winners.map((won) => won.cents)), prize.cents, `${where}: premio entero`);
  }
  const started = periods.filter((period) => period.status !== 'upcoming');
  const all = prizeBalances(periods);
  const each = started.flatMap((period) => prizeBalances([period]));
  for (const row of all) {
    const own = each.filter((other) => other.player.key === row.player.key);
    for (const field of ['paidCents', 'wonCents', 'liveCents'] as const)
      same(row[field], add(own.map((other) => other[field])), `${where}: «Todo» (${field})`);
  }
  same(
    add(all.map((row) => row.paidCents)),
    add(started.map((period) => period.potCents)),
    `${where}: lo puesto y el bote`,
  );
}

function play(seed: number, moved: boolean) {
  const rnd = random(seed);
  const days = calendar(rnd, rnd.int(8, 20), moved);
  let players = Array.from({ length: rnd.int(2, 6) }, (_, i) => newPlayer(i + 1, -1));
  let config: PrizesConfig = {
    ...newTerms(rnd),
    fromRound: rnd.chance(0.3) ? days[rnd.int(0, 3)].label : null,
    toRound: rnd.chance(0.2) ? days[rnd.int(4, days.length - 1)].label : null,
    excluded: {},
    previous: null,
  };
  let ids = players.length;
  const closed = new Map<string, string>();
  /** Quien se va deja sus puntos de lo que ya había acabado, como los guarda el servidor. */
  const leaver = (player: PrizePlayer, today: number): PrizePlayer => {
    const finished = days.filter((day) => day.ends < today);
    const points = finished.map((day) => [day.label, day.points[Number(player.predictionId)] ?? 0]);
    if (finished.length === days.length) points.push(['', player.total]);
    return { ...player, userId: null, predictionId: null, points: Object.fromEntries(points) };
  };
  let predictions = 12;
  for (let today = 0; today <= 7 * days.length + 7; today += rnd.int(1, 5)) {
    const input = () => ({
      config,
      rounds: roundsOn(days, today),
      players,
      ended: days.every((day) => day.ends < today),
      now: at(today),
    });
    const check = (what: string) => {
      const where = `semilla ${seed}, día ${today}, ${what}`;
      const periods = prizePeriods(input());
      checkMoney(periods, where);
      for (const [key, before] of closed) {
        const now = periods.find((period) => period.key === key);
        same(now && frozen(now), before, `${where}: cambia un pago cerrado`);
      }
      for (const period of periods) if (period.closed) closed.set(period.key, frozen(period));
    };
    check('pasa el tiempo');
    if (rnd.chance(0.15)) {
      const toRound = rnd.chance(0.3) ? rnd.pick([null, rnd.pick(days).label]) : config.toRound;
      const fromRound = rnd.chance(0.2) ? rnd.pick([null, rnd.pick(days).label]) : config.fromRound;
      const mine = { ...config, ...newTerms(rnd), fromRound, toRound };
      config = withPaidKept(input(), mergePrizes(config, mine, config).config);
      check(`ajustes nuevos ${JSON.stringify(config)}`);
    }
    if (rnd.chance(0.15)) {
      const open = prizePeriods(input()).filter((item) => !item.closed && item.eligible.length);
      if (open.length) {
        const period = rnd.pick(open);
        const someone = rnd.pick(period.eligible);
        config = togglePrizePlayers(input(), period, [someone.key]) ?? config;
        check(`poner o quitar a ${someone.key} desde ${period.key}`);
      }
    }
    if (rnd.chance(0.08) && ids < 12) {
      const id = (ids += 1);
      for (const day of days) if (day.starts <= today) day.points[id] = 0;
      players = [...players, newPlayer(id, today + 0.5)];
      check(`entra u${id}`);
    }
    if (rnd.chance(0.05)) {
      const unpaid = rnd.pick(players);
      players = players.map((player) =>
        player === unpaid && !player.unpaidSince && !player.points
          ? { ...player, unpaidSince: iso(today) }
          : player,
      );
      check(`${unpaid.key} sin pagar`);
    }
    const here = players.filter((player) => !player.points);
    if (rnd.chance(0.1) && here.length > 1) {
      const gone = rnd.pick(here);
      const rest = players.filter((player) => player !== gone);
      const left = rest.filter((player) => player.points);
      players = [...rest.filter((player) => !player.points), leaver(gone, today), ...left];
      check(`se va ${gone.key}`);
      if (rnd.chance(0.4)) {
        const back = newPlayer(Number(gone.userId), today + 0.5);
        predictions += 1;
        for (const day of days)
          day.points[predictions] = day.starts <= today || rnd.chance(0.3) ? 0 : rnd.int(0, 5);
        players = [{ ...back, predictionId: predictions }, ...players];
        check(`vuelve ${gone.key}`);
      }
    }
    // La clasificación general se reordena con cada partido.
    const [first, ...others] = players;
    if (rnd.chance(0.5) && !first.points)
      players = [
        ...others.filter((player) => !player.points),
        first,
        ...others.filter((player) => player.points),
      ];
  }
}

const failures = (from: number, moved: boolean) =>
  Array.from({ length: 60 }, (_, i) => {
    try {
      play(from + i, moved);
      return '';
    } catch (error) {
      return (error as Error).message;
    }
  }).filter(Boolean);

it('temporadas al azar: el bote cuadra, nadie paga dos veces y lo cerrado no cambia', () => {
  expect(failures(1, false)).toEqual([]);
});

it('temporadas al azar con jornadas aplazadas y adelantadas', () => {
  expect(failures(1001, true)).toEqual([]);
});
