import { describe, expect, it } from 'vitest';
import type { MatchdayPoints, ParticipantScore } from '../../types/api';
import type { PrizesConfig } from '../../services/endpoints/prizes';
import {
  currentPeriodIndex,
  parseEuros,
  prizeBalances,
  prizePeriods,
  prizePlayers,
  prizeRounds,
  togglePrizePlayers,
  winnersOf,
  withPaidKept,
  type PrizePlayer,
} from '../../utils/prizes';

const NOW = Date.parse('2026-12-21T12:00:00Z');

const player = (id: number, total = 0): PrizePlayer => ({
  key: `u${id}`,
  name: `Jugador ${id}`,
  userId: id,
  avatarUrl: null,
  predictionId: id,
  total,
});
const four = [1, 2, 3, 4].map((id) => player(id));

const round = (
  number: number,
  points: Record<string, number> = {},
  state: 'done' | 'live' | 'upcoming' = 'done',
): MatchdayPoints => ({
  label: `Jornada ${number}`,
  date: state === 'upcoming' ? '2027-01-10T20:00:00' : '2026-12-01T20:00:00',
  finished: state === 'done',
  current: false,
  matchCount: 10,
  pointsByPrediction: points,
});

const config = (over: Partial<PrizesConfig> = {}): PrizesConfig => ({
  feeCents: 500,
  roundsPerPayment: 5,
  fromRound: null,
  toRound: null,
  roundPercent: 100,
  shares: [100],
  excluded: {},
  ...over,
});

const periodsOf = (over: Partial<PrizesConfig>, rounds: MatchdayPoints[], ended = false) =>
  prizePeriods({ config: config(over), rounds, players: four, ended, now: NOW });

describe('winnersOf', () => {
  const points = (values: number[]) => (p: PrizePlayer) => values[Number(p.userId) - 1];
  const cents = (values: number[], pot: number, shares: number[]) =>
    winnersOf(four, points(values), pot, shares).map((w) => [w.player.userId, w.place, w.cents]);

  it('un empate se reparte los premios de los puestos que ocupa, y el siguiente cobra el suyo con el puesto del ranking', () => {
    expect(cents([9, 9, 6, 0], 1000, [60, 30, 10])).toEqual([
      [1, 1, 450],
      [2, 1, 450],
      [3, 2, 100],
    ]);
  });

  it('reparte el bote entero aunque no salga exacto', () => {
    const shared = cents([3, 3, 3, 0], 800, [100]);
    expect(shared.map(([, , won]) => won)).toEqual([267, 267, 266]);
  });

  it('con menos gente que premios, no se queda dinero sin repartir', () => {
    const two = winnersOf(four.slice(0, 2), points([9, 3]), 1000, [60, 30, 10]);
    expect(two.map((w) => w.cents)).toEqual([667, 333]);
  });
});

describe('prizePeriods', () => {
  it('5 € cada 5 jornadas desde la 3: pagos seguidos y un premio por jornada', () => {
    const rounds = Array.from({ length: 12 }, (_, i) =>
      round(i + 1, { 1: 9 }, i < 8 ? 'done' : 'upcoming'),
    );
    const periods = periodsOf({ fromRound: 'Jornada 3' }, rounds);
    expect(periods.map((p) => [p.labels[0], p.labels.length, p.status])).toEqual([
      ['Jornada 3', 5, 'done'],
      ['Jornada 8', 5, 'live'],
    ]);
    expect(periods[0].potCents).toBe(2000);
    expect(periods[0].rounds.map((r) => r.cents)).toEqual([400, 400, 400, 400, 400]);
    expect(periods[0].final).toBeNull();
    expect(currentPeriodIndex(periods)).toBe(1);
  });

  it('para en la última jornada elegida', () => {
    const rounds = Array.from({ length: 12 }, (_, i) => round(i + 1));
    const periods = periodsOf({ fromRound: 'Jornada 3', toRound: 'Jornada 7' }, rounds);
    expect(periods).toHaveLength(1);
    expect(periods[0].labels.at(-1)).toBe('Jornada 7');
  });

  it('una jornada en juego da un premio provisional; sin puntos o sin empezar, ninguno', () => {
    const [period] = periodsOf({}, [
      round(1, { 2: 6 }, 'live'),
      round(2, {}, 'live'),
      round(3, {}, 'upcoming'),
    ]);
    expect(period.rounds.map((r) => [r.status, r.winners.length])).toEqual([
      ['live', 1],
      ['live', 0],
      ['upcoming', 0],
    ]);
  });

  it('una jornada acabada en la que nadie puntúa se devuelve entre todos', () => {
    const [period] = periodsOf({ roundsPerPayment: 1 }, [round(1)]);
    expect(period.rounds[0].winners.map((w) => w.cents)).toEqual([500, 500, 500, 500]);
  });

  it('parte por jornadas y parte al final suman el bote; el final va por los puntos del pago', () => {
    const [period] = periodsOf({ roundsPerPayment: 2, roundPercent: 33 }, [
      round(1, { 1: 9, 2: 6 }),
      round(2, { 3: 7, 2: 6 }),
    ]);
    expect(period.rounds.map((r) => r.cents)).toEqual([330, 330]);
    expect(period.final?.cents).toBe(1340);
    expect(period.final?.winners[0]).toMatchObject({ points: 12, player: { userId: 2 } });
  });

  it('sin jornadas (un cuadro), se paga una vez y gana la clasificación general al terminar', () => {
    const input = {
      config: config({ roundsPerPayment: null, roundPercent: 0 }),
      rounds: [],
      players: [player(1, 40), player(2, 55)],
      now: NOW,
    };
    const [live] = prizePeriods({ ...input, ended: false });
    expect(live.status).toBe('live');
    expect(live.final?.winners[0].player.userId).toBe(2);
    expect(prizePeriods({ ...input, ended: true })[0].status).toBe('done');
  });

  it('quien deja de poner dinero no cuenta desde ese pago, sin tocar los anteriores', () => {
    const rounds = [1, 2, 3].map((number) => round(number, { 4: 9, 1: 3 }));
    const periods = periodsOf({ roundsPerPayment: 1, excluded: { 'Jornada 2': ['u4'] } }, rounds);
    expect(periods.map((p) => p.players.length)).toEqual([4, 3, 3]);
    expect(periods.map((p) => p.rounds[0].winners[0].player.userId)).toEqual([4, 1, 1]);
  });
});

describe('cambiar la cuota, el reparto o el tamaño del pago a mitad', () => {
  /** Doce jornadas; acabadas las `done` primeras y en juego la siguiente. */
  const season = (done: number) =>
    Array.from({ length: 12 }, (_, i) =>
      round(i + 1, { 1: 9, 2: 6 }, i < done ? 'done' : i === done ? 'live' : 'upcoming'),
    );
  const input = (saved: PrizesConfig, done: number, ended = false) => ({
    config: saved,
    rounds: season(done),
    players: four,
    ended,
    now: NOW,
  });
  const change = (saved: PrizesConfig, over: Partial<PrizesConfig>, done: number, ended = false) =>
    withPaidKept(input(saved, done, ended), { ...saved, ...over });
  const paysOf = (saved: PrizesConfig, done: number) =>
    prizePeriods(input(saved, done)).map((p) => [p.labels[0], p.labels.length, p.potCents]);

  it('vale desde el pago en curso: los terminados se quedan igual', () => {
    const before = prizePeriods(input(config(), 6));
    const next = change(config(), { feeCents: 1000, roundsPerPayment: 3, shares: [70, 30] }, 6);
    const after = prizePeriods(input(next, 6));
    expect(after[0]).toEqual(before[0]);
    expect(paysOf(next, 6)).toEqual([
      ['Jornada 1', 5, 2000],
      ['Jornada 6', 3, 4000],
      ['Jornada 9', 3, 4000],
      ['Jornada 12', 1, 4000],
    ]);
    // Ana ha puesto 5 € en el primero y 10 € en el que se juega.
    expect(prizeBalances(after)[0]).toMatchObject({
      paidCents: 1500,
      wonCents: 2934,
      liveCents: 934,
    });
  });

  it('antes de que termine el primer pago, corrige todo', () => {
    const next = change(config(), { feeCents: 1000 }, 4);
    expect(next.previous ?? []).toEqual([]);
    expect(paysOf(next, 4).map(([, , pot]) => pot)).toEqual([4000, 4000, 4000]);
  });

  it('dos cambios seguidos en el mismo pago: el del medio no deja rastro', () => {
    const typo = change(config(), { feeCents: 10_000 }, 6);
    const next = change(typo, { feeCents: 1000 }, 6);
    expect(paysOf(next, 6).map(([, , pot]) => pot)).toEqual([2000, 4000, 4000]);
  });

  it('dos cambios en pagos distintos: cada pago con lo que valía entonces', () => {
    const first = change(config(), { feeCents: 1000 }, 6);
    const next = change(first, { feeCents: 1500 }, 10);
    expect(paysOf(next, 10).map(([, , pot]) => pot)).toEqual([2000, 4000, 6000]);
  });

  it('pasar a «Una vez» deja un solo pago con lo que falta, por los puntos de esas jornadas', () => {
    const next = change(config(), { roundsPerPayment: null, roundPercent: 0 }, 6);
    const periods = prizePeriods(input(next, 6));
    expect(paysOf(next, 6)).toEqual([
      ['Jornada 1', 5, 2000],
      ['Jornada 6', 7, 2000],
    ]);
    expect(periods[1].final?.winners[0].points).toBe(63);
  });

  it('un pago aplazado no deja tocar los que ya han terminado después', () => {
    const rounds = season(6).map((item, i) => (i === 0 ? { ...item, finished: false } : item));
    const saved = config({ roundsPerPayment: 2 });
    const next = withPaidKept({ ...input(saved, 6), rounds }, { ...saved, feeCents: 1000 });
    const pots = prizePeriods({ ...input(next, 6), rounds }).map((p) => p.potCents);
    expect(pots).toEqual([2000, 2000, 2000, 4000, 4000, 4000]);
  });

  it('un partido adelantado del pago siguiente no salta el que está en curso', () => {
    const rounds = Array.from({ length: 10 }, (_, i) => ({
      ...round(i + 1, { 1: 9 }, i === 2 || i === 8 ? 'live' : i < 2 ? 'done' : 'upcoming'),
      current: i === 2,
    }));
    const at = { ...input(config(), 0), rounds };
    expect(currentPeriodIndex(prizePeriods(at))).toBe(0);
    const next = withPaidKept(at, { ...config(), feeCents: 1000 });
    expect(prizePeriods({ ...at, config: next }).map((p) => p.potCents)).toEqual([4000, 4000]);
  });

  it('una jornada adelantada entera se queda como estaba, y la cuota nueva vale desde la que está en curso', () => {
    const at = (current: number, saved: PrizesConfig) => ({
      ...input(saved, 0),
      rounds: Array.from({ length: 14 }, (_, i) => ({
        ...round(i + 1, { 1: 9 }, i < current || i === 11 ? 'done' : 'upcoming'),
        current: i === current,
      })),
    });
    const each = config({ roundsPerPayment: 1 });
    expect(currentPeriodIndex(prizePeriods(at(6, each)))).toBe(6);
    const next = withPaidKept(at(6, each), { ...each, feeCents: 1000 });
    const pots = (now: number, saved: PrizesConfig) =>
      prizePeriods(at(now, saved)).map((period) => period.potCents / 400);
    expect(pots(6, next)).toEqual([5, 5, 5, 5, 5, 5, 10, 10, 10, 10, 10, 5, 10, 10]);
    // Un segundo cambio dos jornadas después no toca ni la adelantada ni las del medio ya jugadas.
    const again = withPaidKept(at(8, next), { ...next, feeCents: 2000 });
    expect(pots(8, again)).toEqual([5, 5, 5, 5, 5, 5, 10, 10, 20, 20, 20, 5, 20, 20]);
    // Y ya pasada la adelantada, tampoco.
    const late = withPaidKept(at(12, again), { ...again, feeCents: 3000 });
    expect(pots(12, late)).toEqual([5, 5, 5, 5, 5, 5, 10, 10, 20, 20, 20, 5, 30, 30]);
  });

  it('con una jornada adelantada en medio, lo demás se reparte como si no estuviera', () => {
    const rounds = Array.from({ length: 12 }, (_, i) => ({
      ...round(i + 1, { 1: 9 }, i < 4 || i === 9 ? 'done' : 'upcoming'),
      current: i === 4,
    }));
    const saved = config({ roundsPerPayment: 1, feeCents: 100 });
    const at = { ...input(saved, 0), rounds };
    const pays = (over: Partial<PrizesConfig>) =>
      prizePeriods({ ...at, config: withPaidKept(at, { ...saved, ...over }) })
        .slice(4)
        .map((p) => [p.labels.map((label) => Number(label.slice(8))), p.feeCents]);
    expect(pays({ roundsPerPayment: null, feeCents: 5000 })).toEqual([
      [[5, 6, 7, 8, 9, 11, 12], 5000],
      [[10], 100],
    ]);
    expect(pays({ roundsPerPayment: 3, feeCents: 300 })).toEqual([
      [[5, 6, 7], 300],
      [[8, 9, 11], 300],
      [[10], 100],
      [[12], 300],
    ]);
    expect(pays({ feeCents: 200, toRound: 'Jornada 7' })).toEqual([
      [[5], 200],
      [[6], 200],
      [[7], 200],
      [[10], 100],
    ]);
    // Aunque la que está en curso ya haya empezado y la adelantada sea la siguiente.
    const next = rounds.map((item, i) => ({
      ...item,
      ...(i === 8 ? round(9, { 1: 9 }, 'live') : i < 8 ? round(i + 1, { 1: 9 }) : {}),
      current: i === 8,
    }));
    const live = { ...at, rounds: next };
    const changed = prizePeriods({
      ...live,
      config: withPaidKept(live, { ...saved, feeCents: 200 }),
    });
    expect(changed.slice(7).map((p) => p.feeCents)).toEqual([100, 200, 100, 200, 200]);
  });

  it('con una adelantada guardada aparte, un segundo cambio no cobra dos veces ni parte lo terminado', () => {
    /** Va la jornada `now`, empezada; la 10 se jugó antes de tiempo. */
    const at = (now: number, saved: PrizesConfig) => ({
      ...input(saved, 0),
      rounds: Array.from({ length: 12 }, (_, i) => ({
        ...round(
          i + 1,
          { 1: 9 },
          i + 1 < now || i === 9 ? 'done' : i + 1 === now ? 'live' : 'upcoming',
        ),
        current: i + 1 === now,
      })),
    });
    const pays = (now: number, saved: PrizesConfig) =>
      prizePeriods(at(now, saved))
        .slice(4)
        .map((p) => [p.labels.map((label) => Number(label.slice(8))).join(' '), p.feeCents]);
    const change = (now: number, saved: PrizesConfig, over: Partial<PrizesConfig>) =>
      withPaidKept(at(now, saved), { ...saved, ...over });
    const each = config({ roundsPerPayment: 1, feeCents: 100 });

    const once = change(5, each, { roundsPerPayment: null, feeCents: 5000 });
    expect(pays(6, change(6, once, { feeCents: 6000 }))).toEqual([
      ['5 6 7 8 9 11 12', 6000],
      ['10', 100],
    ]);
    expect(currentPeriodIndex(prizePeriods(at(12, once)))).toBe(4);

    const threes = change(5, each, { roundsPerPayment: 3, feeCents: 300 });
    expect(pays(12, change(12, threes, { feeCents: 900 }))).toEqual([
      ['5 6 7', 300],
      ['8 9 11', 300],
      ['10', 100],
      ['12', 900],
    ]);

    const until = change(5, each, { toRound: 'Jornada 7', feeCents: 200 });
    expect(pays(7, change(7, until, { feeCents: 400 }))).toEqual([
      ['5', 200],
      ['6', 200],
      ['7', 400],
      ['10', 100],
    ]);
    // Guardado antes de apuntar las adelantadas aparte: la ya jugada no cambia.
    const { roundPercent, shares } = each;
    const terms = { feeCents: 100, roundsPerPayment: 1, roundPercent, shares };
    const old = { ...each, feeCents: 200, previous: [{ through: 'Jornada 10', ...terms }] };
    expect(pays(6, change(6, old, { feeCents: 300 }))[5]).toEqual(['10', 100]);
  });

  it('un tramo adelantado con otro dentro no repite jornadas', () => {
    const terms = { feeCents: 100, roundsPerPayment: 3, roundPercent: 100, shares: [100] };
    const saved = config({
      feeCents: 900,
      previous: [
        { from: 'Jornada 3', through: 'Jornada 7', ...terms },
        { from: 'Jornada 4', through: 'Jornada 6', ...terms },
      ],
    });
    const labels = prizePeriods(input(saved, 2)).flatMap((period) => period.labels);
    expect(new Set(labels).size).toBe(labels.length);
  });

  describe('con una jornada aplazada', () => {
    /** Doce jornadas jugadas de veinte, con la 7 pendiente: el pago actual es el de la 11 a la 15. */
    const rounds = Array.from({ length: 20 }, (_, i) =>
      round(i + 1, { 1: 9, 2: 6 }, i === 6 ? 'live' : i < 12 ? 'done' : 'upcoming'),
    );
    const at = (saved: PrizesConfig) => ({ ...input(saved, 0), rounds });
    const keep = (saved: PrizesConfig, over: Partial<PrizesConfig>) =>
      withPaidKept(at(saved), { ...saved, ...over });
    const paid = (saved: PrizesConfig) =>
      prizePeriods(at(saved)).map((p) => [p.labels[0], p.labels.length, p.potCents]);
    const before = paid(config());

    it('la cuota nueva vale desde el pago actual y el que espera se queda como estaba', () => {
      const next = keep(config(), { feeCents: 1000 });
      expect(paid(next)).toEqual([
        ['Jornada 1', 5, 2000],
        ['Jornada 6', 5, 2000],
        ['Jornada 11', 5, 4000],
        ['Jornada 16', 5, 4000],
      ]);
      // Al jugarse el aplazado, tampoco cambia.
      const played = rounds.map((item, i) => (i === 6 ? { ...item, finished: true } : item));
      expect(prizePeriods({ ...at(next), rounds: played })[1]).toEqual(
        prizePeriods({ ...at(config()), rounds: played })[1],
      );
    });

    it('el tamaño nuevo no parte el pago que espera', () => {
      expect(paid(keep(config(), { roundsPerPayment: 2 })).slice(0, 4)).toEqual([
        ['Jornada 1', 5, 2000],
        ['Jornada 6', 5, 2000],
        ['Jornada 11', 2, 2000],
        ['Jornada 13', 2, 2000],
      ]);
    });

    it('«Hasta» no lo recorta y «Desde» no se mueve', () => {
      expect(paid(keep(config(), { toRound: 'Jornada 8' }))).toEqual(before.slice(0, 2));
      expect(paid(keep(config(), { toRound: 'Jornada 13' }))).toEqual([
        ...before.slice(0, 2),
        ['Jornada 11', 3, 2000],
      ]);
      expect(paid(keep(config(), { fromRound: 'Jornada 3' }))).toEqual(before);
    });

    it('dos cambios seguidos: el del medio no deja rastro', () => {
      const typo = keep(config(), { feeCents: 10_000 });
      const next = keep(typo, { feeCents: 1000 });
      expect(paid(next).map(([, , pot]) => pot)).toEqual([2000, 2000, 4000, 4000]);
    });

    it('un cambio de un pago anterior se conserva', () => {
      const first = withPaidKept(input(config(), 6), { ...config(), feeCents: 700 });
      const next = keep(first, { feeCents: 1000 });
      expect(paid(next).map(([, , pot]) => pot)).toEqual([2000, 2800, 4000, 4000]);
    });

    it('si el aplazado es del primer pago, tampoco se rehace', () => {
      const first = season(6).map((item, i) => (i === 2 ? { ...item, finished: false } : item));
      const saved = { ...input(config(), 6), rounds: first };
      const next = withPaidKept(saved, { ...config(), feeCents: 1000, fromRound: 'Jornada 2' });
      expect(prizePeriods({ ...saved, config: next }).map((p) => [p.key, p.potCents])).toEqual([
        ['Jornada 1', 2000],
        ['Jornada 6', 4000],
        ['Jornada 11', 4000],
      ]);
    });
  });

  it('con todo terminado no cambia nada, vaya o no por jornadas', () => {
    expect(paysOf(change(config(), { feeCents: 1000 }, 12, true), 12)[0]).toEqual([
      'Jornada 1',
      5,
      2000,
    ]);
    const bracket = { ...input(config({ roundsPerPayment: null }), 0, true), rounds: [] };
    const next = withPaidKept(bracket, { ...bracket.config, feeCents: 1000 });
    expect(prizePeriods({ ...bracket, config: next })[0].potCents).toBe(2000);
    // Con el cuadro en juego, el único pago sigue en curso.
    const live = { ...bracket, ended: false };
    const fixed = withPaidKept(live, { ...bracket.config, feeCents: 1000 });
    expect(prizePeriods({ ...live, config: fixed })[0].potCents).toBe(4000);
  });

  it('mover «Desde» o «Hasta» tampoco toca los pagos terminados', () => {
    const saved = config({ toRound: 'Jornada 8' });
    const before = paysOf(saved, 9);
    expect(before.map(([key, count]) => [key, count])).toEqual([
      ['Jornada 1', 5],
      ['Jornada 6', 3],
    ]);
    // Alargar: lo pagado se queda y sigue un pago nuevo.
    expect(paysOf(change(saved, { toRound: null }, 9), 9)).toEqual([
      ...before,
      ['Jornada 9', 4, 2000],
    ]);
    // Acortar por dentro de un pago terminado, o mover el principio: nada cambia.
    expect(paysOf(change(saved, { toRound: 'Jornada 4' }, 9), 9)).toEqual(before);
    expect(paysOf(change(saved, { fromRound: 'Jornada 3' }, 9), 9)).toEqual(before);
    // Sin pagos terminados, sí se mueven.
    expect(change(saved, { fromRound: 'Jornada 3' }, 2).fromRound).toBe('Jornada 3');
  });

  it('una configuración de antes, sin ese dato, da los mismos pagos', () => {
    expect(paysOf(config(), 6)).toEqual(paysOf(config({ previous: null }), 6));
    expect(paysOf(config(), 6).map(([, , pot]) => pot)).toEqual([2000, 2000, 2000]);
  });
});

it('el saldo separa lo ganado de lo que está en juego y cuenta los pagos empezados', () => {
  const periods = periodsOf({ roundsPerPayment: 1 }, [
    round(1, { 1: 9 }),
    round(2, { 1: 9 }, 'live'),
    round(3, {}, 'upcoming'),
  ]);
  const [first, second] = prizeBalances(periods);
  expect(first).toMatchObject({ paidCents: 1000, wonCents: 2000, liveCents: 2000 });
  expect(second).toMatchObject({ paidCents: 1000, wonCents: 0, liveCents: 0 });
});

it('solo hay premio por jornada en las ligas que puntúan partido a partido', () => {
  const rounds = [round(1), { ...round(2), label: 'Octavos de final' }];
  expect(prizeRounds(rounds, 'MATCH_DAY')).toHaveLength(2);
  expect(prizeRounds(rounds, 'SEASON', ['MATCHDAYS', 'KNOCKOUTS'])).toHaveLength(1);
  expect(prizeRounds(rounds, 'SEASON', ['KNOCKOUTS'])).toHaveLength(0);
  expect(prizeRounds(rounds, 'SURVIVOR')).toHaveLength(0);
});

it('quien tiene la cuota pendiente no juega', () => {
  const rows = [
    { id: 1, userId: 7, name: 'Ana', total: 3, pending: false },
    { id: 2, userId: null, name: 'Invitado', total: 1, pending: false },
    { id: 3, userId: 9, name: 'Luis', total: 9, pending: true },
  ] as ParticipantScore[];
  expect(prizePlayers(rows).map((p) => p.key)).toEqual(['u7', 'p2']);
});

it('lee cantidades en euros con coma o punto', () => {
  expect(['5', '5,5', '0.50', '', 'abc', '5,555'].map(parseEuros)).toEqual([
    500,
    550,
    50,
    null,
    null,
    null,
  ]);
});

it('marcar a alguien sin pagar no toca los pagos ya acabados, y sale del que está en juego', () => {
  const people = prizePlayers(
    [
      { id: 1, userId: 1, name: 'Ana', total: 9, pending: true },
      { id: 2, userId: 2, name: 'Luis', total: 3, pending: false },
      { id: 3, userId: 3, name: 'Eva', total: 5, pending: true },
    ] as ParticipantScore[],
    [
      { userId: 1, joinedAt: null, unpaidSince: '2026-12-05T10:00:00Z' },
      { userId: 3, joinedAt: null, unpaidSince: null },
    ],
  );
  const done = (number: number, endDate: string) => ({ ...round(number, { 1: 9, 2: 3 }), endDate });
  const pay = prizePeriods({
    config: config({ roundsPerPayment: 1 }),
    rounds: [
      done(1, '2026-12-03T20:00:00Z'),
      done(2, '2026-12-07T20:00:00Z'),
      round(3, { 1: 9, 2: 3 }, 'live'),
    ],
    players: people,
    ended: false,
    now: NOW,
  });
  // Ana estaba pagada al acabar el primero; Eva no ha pagado nunca.
  expect(pay.map((period) => period.players.map((p) => p.name))).toEqual([
    ['Ana', 'Luis'],
    ['Luis'],
    ['Luis'],
  ]);
  expect(pay[0].rounds[0].winners[0].player.name).toBe('Ana');
});

describe('quien entra con un pago ya acabado', () => {
  const ended = (number: number, points: Record<string, number>): MatchdayPoints => ({
    ...round(number, points),
    endDate: '2026-12-03T20:00:00Z',
  });
  const late = (over = {}) => ({ ...player(5), joinedAt: '2026-12-10T10:00:00Z', ...over });
  const pay = (people: PrizePlayer[], rounds: MatchdayPoints[], over: Partial<PrizesConfig> = {}) =>
    prizePeriods({
      config: config({ roundsPerPayment: 1, ...over }),
      rounds,
      players: people,
      ended: false,
      now: NOW,
    });

  it('no cambia el bote de ese pago y sí cuenta en el siguiente', () => {
    const [first, second] = pay([...four, late()], [ended(1, { 1: 9 }), round(2, {}, 'live')]);
    expect(first.potCents).toBe(2000);
    expect(first.eligible).toHaveLength(4);
    expect(second.potCents).toBe(2500);
  });

  it('si sumó en ese pago, entró antes de acabar o no se sabe cuándo, cuenta', () => {
    expect(pay([...four, late()], [ended(1, { 5: 3 })])[0].potCents).toBe(2500);
    const before = late({ joinedAt: '2026-12-02T10:00:00Z' });
    expect(pay([...four, before], [ended(1, {})])[0].potCents).toBe(2500);
    expect(pay([...four, late({ joinedAt: null })], [ended(1, {})])[0].potCents).toBe(2500);
    expect(pay([...four, late()], [round(1)])[0].potCents).toBe(2500);
  });

  it('si además se quitó a mano, sigue quitado en los pagos siguientes', () => {
    const input = {
      config: config({ roundsPerPayment: 1, excluded: { 'Jornada 1': ['u5'] } }),
      rounds: [ended(1, {})],
      players: [...four, late()],
      ended: false,
      now: NOW,
    };
    const [first] = prizePeriods(input);
    expect(togglePrizePlayers(input, first, ['u2'])?.excluded).toEqual({
      'Jornada 1': ['u5', 'u2'],
    });
    // Entre dos administradores no pueden dejar el pago sin nadie.
    expect(togglePrizePlayers(input, first, ['u1', 'u2', 'u3', 'u4'])).toBeNull();
  });
});

it('el céntimo suelto de un empate no cambia de dueño cuando se mueve la clasificación', () => {
  const rounds = [round(1, { 1: 9, 2: 9, 3: 9 })];
  const winners = (players: PrizePlayer[]) =>
    prizePeriods({
      config: config({ feeCents: 200 }),
      rounds,
      players,
      ended: false,
      now: NOW,
    })[0].rounds[0].winners.map((winner) => [winner.player.key, winner.cents]);
  expect(winners([...four].reverse())).toEqual(winners(four));
  expect(winners(four)).toEqual([
    ['u1', 267],
    ['u2', 267],
    ['u3', 266],
  ]);
});

describe('un cuadro ya terminado', () => {
  const final = { ...round(1), label: 'Final', endDate: '2026-12-10T20:00:00Z' };
  const pay = (changed: Partial<PrizePlayer>, calendar?: MatchdayPoints[]) => {
    const [period] = prizePeriods({
      config: config({ roundsPerPayment: null, roundPercent: 0 }),
      rounds: [],
      players: [player(1, 30), player(2, 20), { ...player(3, 40), ...changed }],
      ended: true,
      calendar,
      now: NOW,
    });
    return [period.potCents, period.final?.winners[0].player.key];
  };

  it.each([
    [
      'sin pagar después de la final: sigue contando',
      { unpaidSince: '2026-12-15T10:00:00Z' },
      1500,
      'u3',
    ],
    [
      'sin pagar desde antes de la final: no cuenta',
      { unpaidSince: '2026-12-05T10:00:00Z' },
      1000,
      'u1',
    ],
    [
      'entra después sin puntos: no cambia el bote',
      { joinedAt: '2026-12-15T10:00:00Z', total: 0 },
      1000,
      'u1',
    ],
    [
      'un toque de más después de la final, sin haber pagado nunca: no cuenta',
      { paidSince: '2026-12-15T10:00:00Z', unpaidSince: '2026-12-15T10:01:00Z' },
      1000,
      'u1',
    ],
    [
      'lo mismo, sin pagar desde antes de la final: no cuenta',
      {
        unpaidBefore: '2026-12-05T10:00:00Z',
        paidSince: '2026-12-15T10:00:00Z',
        unpaidSince: '2026-12-15T10:01:00Z',
      },
      1000,
      'u1',
    ],
    [
      'pagó la víspera y se le quitó al día siguiente: cuenta',
      { paidSince: '2026-12-09T22:00:00Z', unpaidSince: '2026-12-11T10:00:00Z' },
      1500,
      'u3',
    ],
    ['entró después pero tiene puntos: cuenta', { joinedAt: '2026-12-15T10:00:00Z' }, 1500, 'u3'],
  ])('%s', (_name, changed, pot, winner) => {
    expect(pay(changed, [final])).toEqual([pot, winner]);
  });

  it('sin saber cuándo acabó, quien ganó se queda', () => {
    expect(pay({ unpaidSince: '2026-12-15T10:00:00Z' })).toEqual([1500, 'u3']);
    expect(pay({ unpaidSince: '2026-12-15T10:00:00Z' }, [round(1)])).toEqual([1500, 'u3']);
  });
});

it('quitar a alguien del pago en curso no toca uno adelantado ya cerrado, y sí los que van detrás', () => {
  const rounds = [1, 2, 3, 4, 5, 6].map((number) => ({
    ...round(number, { 1: 9 }, number === 1 || number === 4 ? 'done' : 'upcoming'),
    current: number === 2,
  }));
  const input = {
    config: config({ roundsPerPayment: 1 }),
    rounds,
    players: four,
    ended: false,
    now: NOW,
  };
  const next = togglePrizePlayers(input, prizePeriods(input)[1], ['u4'])!;
  const count = (saved: PrizesConfig) =>
    prizePeriods({ ...input, config: saved }).map((period) => period.players.length);
  expect(count(next)).toEqual([4, 3, 3, 4, 3, 3]);
  // Corregir a mano uno ya cerrado sí vale para los de después, como hasta ahora.
  expect(count(togglePrizePlayers(input, prizePeriods(input)[0], ['u4'])!)).toEqual([
    3, 3, 3, 3, 3, 3,
  ]);
});

it('adelantar «Desde» no devuelve al bote a quien no jugaba', () => {
  const rounds = [1, 2, 3, 4].map((number) => round(number, {}, 'upcoming'));
  const saved = config({ fromRound: 'Jornada 3', excluded: { 'Jornada 3': ['u4'] } });
  const input = { config: saved, rounds, players: four, ended: false, now: NOW };
  const next = withPaidKept(input, { ...saved, fromRound: null });
  expect(prizePeriods({ ...input, config: next }).map((p) => p.potCents)).toEqual([1500]);
});

it('terminada una liga de un solo pago, cambiar «Hasta» no lo pasa de la general a los puntos por jornada', () => {
  const rounds = [round(1, { 1: 9 }), round(2, { 1: 9 })];
  const input = {
    config: config({ roundsPerPayment: null, roundPercent: 0 }),
    rounds,
    // El 2 gana la general por el pichichi.
    players: [player(1, 18), player(2, 25)],
    ended: true,
    now: NOW,
  };
  for (const toRound of ['Jornada 1', 'Jornada 2']) {
    const next = withPaidKept(input, { ...input.config, toRound, feeCents: 900 });
    const [period, ...others] = prizePeriods({ ...input, config: next });
    expect(others).toEqual([]);
    expect(period.potCents).toBe(1000);
    expect(period.final?.winners[0].player.key).toBe('u2');
  }
});

it.each([
  ['0', 0],
  ['0,01', 1],
  ['10000', 1_000_000],
  ['0,29', 29],
  [' 5 ', 500],
  ['-5', null],
  ['5,', null],
  [',5', null],
  ['1.000,50', null],
  ['5 €', null],
  ['1e3', null],
  ['123456', null],
])('la cuota «%s» se lee como %s céntimos', (text, cents) => {
  expect(parseEuros(text)).toBe(cents);
});

it('sin nadie, con una persona o con el bote mínimo no se pierde ni se inventa dinero', () => {
  const rounds = [round(1, { 1: 3 })];
  const pay = (players: PrizePlayer[], shares: number[]) =>
    prizePeriods({
      config: config({ feeCents: 1, roundsPerPayment: 1, shares }),
      rounds,
      players,
      ended: false,
      now: NOW,
    })[0];
  expect(pay([], [100])).toMatchObject({ potCents: 0, rounds: [], final: null });
  for (const count of [1, 2, 3, 4])
    for (const shares of [[100], [70, 30], [1, 99], [60, 30, 10]]) {
      const period = pay(four.slice(0, count), shares);
      expect(period.rounds[0].winners.reduce((sum, winner) => sum + winner.cents, 0)).toBe(count);
    }
});

describe('quien se va de la liga', () => {
  const rows = [
    { id: 1, userId: 1, name: 'Ana', total: 9 },
    { id: 2, userId: 2, name: 'Luis', total: 20 },
    { id: 3, userId: 3, name: 'Eva', total: 4 },
  ] as ParticipantScore[];
  const joinedAt = '2026-08-01T10:00:00Z';
  const members = [1, 2, 3].map((userId) => ({ userId, joinedAt }));
  const points = { 1: 5, 2: 9, 3: 1 };
  const days = (second: 'done' | 'live') =>
    [round(1, points), round(2, points, second), round(3, {}, 'upcoming')].map((day, i) => ({
      ...day,
      endDate: `2026-12-0${i + 1}T20:00:00Z`,
    }));
  const luis = { key: 'u2', name: 'Luis', joinedAt, points: { 'Jornada 1': 9 } };
  const others = rows.filter((row) => row.userId !== 2);
  const pay = (players: PrizePlayer[], rounds: MatchdayPoints[], ended = false, size = 1) =>
    prizePeriods({
      config: config({ roundsPerPayment: size || null, roundPercent: size ? 100 : 0 }),
      rounds,
      players,
      ended,
      now: NOW,
    });
  const summary = (periods: ReturnType<typeof pay>) =>
    periods.map((period) => [
      period.potCents,
      [...period.rounds, ...(period.final ? [period.final] : [])].flatMap((prize) =>
        prize.winners.map((winner) => [winner.player.key, winner.points, winner.cents]),
      ),
    ]);

  it('sigue en los pagos que ya habían acabado y no en el que se juega', () => {
    const before = summary(pay(prizePlayers(rows, members), days('live')));
    const after = summary(pay(prizePlayers(others, members, [luis]), days('live')));
    expect(after[0]).toEqual(before[0]);
    expect(after[0]).toEqual([1500, [['u2', 9, 1500]]]);
    expect(after[1]).toEqual([1000, [['u1', 5, 1000]]]);
    // Tampoco entra cuando ese acaba.
    expect(summary(pay(prizePlayers(others, members, [luis]), days('done')))[1]).toEqual(after[1]);
  });

  it('con la cuota pendiente al irse, solo en los de antes de estarlo', () => {
    const left = {
      ...luis,
      unpaidSince: '2026-12-01T23:00:00Z',
      points: { 'Jornada 1': 9, 'Jornada 2': 9 },
    };
    const pots = pay(prizePlayers(others, members, [left]), days('done')).map((p) => p.potCents);
    expect(pots.slice(0, 2)).toEqual([1500, 1000]);
  });

  it('si vuelve, no paga dos veces y «Todo» lo junta con su nombre de ahora', () => {
    const back = { id: 9, userId: 2, name: 'Luis M.', total: 0, avatarUrl: 'foto' };
    const players = prizePlayers(
      [...others, back as ParticipantScore],
      [
        ...members.filter(({ userId }) => userId !== 2),
        { userId: 2, joinedAt: '2026-12-02T10:00:00Z' },
      ],
      [luis],
    );
    const periods = pay(players, days('live'));
    expect(periods.map((period) => period.potCents)).toEqual([1500, 1500, 1500]);
    const all = prizeBalances(periods).filter((row) => row.player.key === 'u2');
    expect(all).toMatchObject([
      { paidCents: 1000, wonCents: 1500, player: { name: 'Luis M.', avatarUrl: 'foto' } },
    ]);
  });

  it('sin jornadas, cuenta si la liga ya había terminado, y si no, no', () => {
    const over = { ...luis, points: { '': 20 } };
    const before = summary(pay(prizePlayers(rows, members), [], true, 0));
    expect(before).toEqual([[1500, [['u2', 20, 1500]]]]);
    expect(summary(pay(prizePlayers(others, members, [over]), [], true, 0))).toEqual(before);
    expect(summary(pay(prizePlayers(others, members, [luis]), [], true, 0))).toEqual([
      [1000, [['u1', 9, 1000]]],
    ]);
  });

  it('un aplazado al que ponen fecha reabre su pago con la misma gente y sin tocar los demás', () => {
    const left = { ...luis, points: { 'Jornada 1': 9, 'Jornada 2': 9 } };
    const players = prizePlayers(others, members, [left]);
    const closed = pay(players, days('done'));
    const reopened = pay(players, days('live'));
    expect(closed[1]).toMatchObject({ closed: true, potCents: 1500 });
    expect(reopened[1]).toMatchObject({ closed: false, status: 'live', potCents: 1500 });
    expect(reopened[0]).toEqual(closed[0]);
    // Al jugarse, gana quien sume más con ese partido dentro.
    const played = days('done').map((day, i) =>
      i === 1 ? { ...day, pointsByPrediction: { 1: 12, 3: 1 } } : day,
    );
    expect(summary(pay(players, played))[1]).toEqual([1500, [['u1', 12, 1500]]]);
  });
});
