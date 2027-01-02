import { describe, expect, it } from 'vitest';
import type { CashMove, PrizesConfig, Wallet } from '../../services/endpoints/prizes';
import type { MatchdayPoints, ParticipantScore } from '../../types/api';
import {
  prizePeriods,
  prizePlayers,
  previewPeriod,
  withPaidKept,
  type PrizeInput,
} from '../../utils/prizes';
import { setPaused, startWallet, walletLines, walletRows } from '../../utils/wallet';

const DAY = 86_400_000;
const START = Date.parse('2027-01-02T14:00:00Z');
const at = (day: number) => new Date(START + day * DAY).toISOString();

/** Jornada `n`, una por semana desde la 1; gana quien más puntos tenga en `points` (por id de predicción). */
const round = (n: number, points: Record<number, number> | null, current = false): MatchdayPoints =>
  ({
    label: `Jornada ${n}`,
    date: at((n - 1) * 7),
    endDate: at((n - 1) * 7 + 2),
    finished: points != null,
    current,
    matchCount: 10,
    pointsByPrediction: Object.fromEntries(
      Object.entries(points ?? {}).map(([id, value]) => [String(id), value]),
    ),
  }) as MatchdayPoints;

const row = (id: number, name: string, pending = false) =>
  ({ id, userId: id, name, total: 0, avatarUrl: null, pending }) as unknown as ParticipantScore;

const WALLET: Wallet = {
  from: null,
  prizesToWallet: true,
  mustHaveFunds: false,
  carryPrizes: false,
  opening: null,
};
const config = (wallet: Partial<Wallet> = {}, more: Partial<PrizesConfig> = {}) => ({
  feeCents: 100,
  roundsPerPayment: 1,
  fromRound: null,
  toRound: null,
  roundPercent: 100,
  shares: [100],
  excluded: {},
  ...more,
  wallet: { ...WALLET, ...wallet },
});
const cash = (id: number, user: number, cents: number, day = -1): CashMove => ({
  id,
  key: `u${user}`,
  cents,
  at: at(day),
});

const people = [row(1, 'Ana'), row(2, 'Blas'), row(3, 'Carla')];
const season = (
  rounds: MatchdayPoints[],
  moves: CashMove[],
  now: number,
): Omit<PrizeInput, 'config'> => ({
  rounds,
  players: prizePlayers(people),
  ended: false,
  moves,
  now,
});
const balances = (conf: ReturnType<typeof config>, input: Omit<PrizeInput, 'config'>) =>
  Object.fromEntries(
    walletRows(
      conf,
      prizePeriods({ config: conf, ...input }),
      input.players,
      input.moves ?? [],
      input.rounds,
    ).map((item) => [item.player.name, item.cents]),
  );

describe('saldo por jornadas', () => {
  const rounds = [
    round(1, { 1: 9, 2: 3, 3: 1 }),
    round(2, { 1: 2, 2: 8, 3: 8 }),
    round(3, null, true),
    round(4, null),
  ];
  const moves = [cash(1, 1, 500), cash(2, 2, 400)];

  it('descuenta la cuota de cada jornada empezada y suma lo ganado', () => {
    // Jornada 1: los 3 € son para Ana. Jornada 2: 1,50 € para Blas y para Carla. La 3 no ha empezado.
    const input = season(rounds, moves, START + 10 * DAY);
    expect(balances(config(), input)).toEqual({ Ana: 600, Blas: 350, Carla: -50 });
    // Al empezar la 3, baja 1 € a cada uno; el premio aún no cuenta.
    expect(balances(config(), { ...input, now: START + 14.5 * DAY })).toEqual({
      Ana: 500,
      Blas: 250,
      Carla: -150,
    });
  });

  it('con los premios aparte, el saldo solo baja', () => {
    const input = season(rounds, moves, START + 10 * DAY);
    expect(balances(config({ prizesToWallet: false }), input)).toEqual({
      Ana: 300,
      Blas: 200,
      Carla: -200,
    });
  });

  it('pone delante a quien debe y dice cuántas jornadas cubre', () => {
    const conf = config();
    const input = season(rounds, [...moves, cash(3, 2, -250)], START + 10 * DAY);
    const list = walletRows(
      conf,
      prizePeriods({ config: conf, ...input }),
      input.players,
      input.moves!,
      rounds,
    );
    expect(list.map((item) => [item.player.name, item.covers, item.toTheEnd])).toEqual([
      ['Carla', 0, false],
      ['Blas', 1, false],
      ['Ana', 2, true],
    ]);
  });

  it('sin saldo no se entra en el bote, y pagar con la jornada acabada no mete a nadie en él', () => {
    const conf = config({ mustHaveFunds: true });
    const late = cash(3, 3, 500, 5);
    const input = season(rounds, [...moves, late], START + 10 * DAY);
    const periods = prizePeriods({ config: conf, ...input });
    expect(periods[0].players.map((player) => player.name)).toEqual(['Ana', 'Blas']);
    expect(periods[0].potCents).toBe(200);
    expect(periods[1].players.map((player) => player.name)).toEqual(['Ana', 'Blas', 'Carla']);
  });

  it('los movimientos suman el saldo, de lo último a lo primero', () => {
    const conf = config();
    const input = season(rounds, moves, START + 10 * DAY);
    const periods = prizePeriods({ config: conf, ...input });
    const lines = walletLines(conf.wallet, 'u2', periods, rounds, moves);
    expect(lines.map((line) => [line.kind, line.cents])).toEqual([
      ['prize', 150],
      ['fee', -100],
      ['fee', -100],
      ['cash', 400],
    ]);
  });
});

describe('pausar a alguien', () => {
  // La 4 se ha adelantado y ya ha empezado; la 2 y la 3 están por jugar.
  const rounds = [
    round(1, { 1: 9 }),
    round(2, null, true),
    round(3, null),
    { ...round(4, null), date: at(2) },
    round(5, null),
  ];
  const input = { ...season(rounds, [], START + 4 * DAY), config: config() };
  const playing = (conf: PrizesConfig, now = input.now) =>
    prizePeriods({ ...input, config: conf, now }).map((period) =>
      period.players.some((player) => player.key === 'u2'),
    );

  it('sale de las jornadas sin empezar, no de las empezadas', () => {
    const paused = setPaused(input, 'u2', true)!;
    expect(playing(paused)).toEqual([true, false, false, true, false]);
    expect(balances(paused as typeof input.config, input)).toEqual(balances(input.config, input));
  });

  it('vuelve desde la próxima y lo que se saltó sigue sin contar', () => {
    const paused = setPaused(input, 'u2', true)!;
    const now = START + 7.5 * DAY;
    const back = setPaused({ ...input, config: paused, now }, 'u2', false)!;
    expect(playing(back, now)).toEqual([true, false, true, true, true]);
  });

  it('no deja un bote sin nadie', () => {
    const all = setPaused({ ...input, config: setPaused(input, 'u1', true)! }, 'u2', true)!;
    expect(setPaused({ ...input, config: all }, 'u3', true)).toBeNull();
  });
});

describe('pasar al saldo una liga que pagaba de varias en varias', () => {
  const old: PrizesConfig = {
    feeCents: 500,
    roundsPerPayment: 2,
    fromRound: 'Jornada 1',
    toRound: null,
    roundPercent: 100,
    shares: [100],
    excluded: {},
  };
  const byRound: PrizesConfig = {
    ...old,
    feeCents: 250,
    roundsPerPayment: 1,
    wallet: { ...WALLET, carryPrizes: true },
  };
  // Carla no había pagado: no jugaba el bote.
  const rows = [row(1, 'Ana'), row(2, 'Blas'), row(3, 'Carla', true)];
  const change = (rounds: MatchdayPoints[], now: number) => {
    const before = { config: old, rounds, players: prizePlayers(rows), ended: false, now };
    const next = startWallet(before, withPaidKept(before, byRound), rows);
    // Con saldo ya nadie sale como pendiente.
    const after = { rounds, players: prizePlayers(people), ended: false, moves: [], now };
    const conf = next as ReturnType<typeof config>;
    return { before, conf, after, periods: prizePeriods({ config: conf, ...after }) };
  };

  it('lo ya jugado no cambia, y lo ganado pasa al saldo', () => {
    const rounds = [
      round(1, { 1: 9, 3: 20 }),
      round(2, { 2: 9 }),
      round(3, null, true),
      round(4, null),
    ];
    const { before, conf, after, periods } = change(rounds, START + 10 * DAY);
    const was = prizePeriods(before)[0];
    expect(periods[0].potCents).toBe(was.potCents);
    expect(periods[0].players.map((player) => player.name)).toEqual(['Ana', 'Blas']);
    expect(conf.wallet.from).toBe('Jornada 3');
    expect(conf.wallet.opening).toBeNull();
    expect(periods[1].players).toHaveLength(3);
    expect(balances(conf, after)).toEqual({ Ana: 500, Blas: 500, Carla: 0 });
  });

  it('quien había pagado el pago en curso empieza con ese dinero', () => {
    const rounds = [
      round(1, { 1: 9 }, false),
      round(2, null, true),
      round(3, null),
      round(4, null),
    ];
    const { conf, after } = change(rounds, START + 5 * DAY);
    expect(conf.wallet.opening).toEqual({ cents: 500, keys: ['u1', 'u2'] });
    // La 1 se descuenta a 2,50 € y Ana gana el bote de los tres.
    expect(balances(conf, after)).toEqual({ Ana: 1000, Blas: 250, Carla: -250 });
  });

  it('los movimientos cuentan la historia desde la primera jornada y suman el saldo', () => {
    const rounds = [round(1, { 1: 9 }), round(2, { 1: 9, 2: 9 }), round(3, null, true)];
    for (const carryPrizes of [true, false]) {
      const { conf: changed, after } = change(rounds, START + 20 * DAY);
      const conf = { ...changed, wallet: { ...changed.wallet, carryPrizes } };
      const periods = prizePeriods({ config: conf, ...after });
      const lines = walletLines(conf.wallet, 'u1', periods, rounds, []);
      expect(lines.map(({ kind, labels, cents }) => [kind, labels.join(), cents])).toEqual([
        ['fee', 'Jornada 3', -250],
        ...(carryPrizes ? [] : [['payout', 'Jornada 1,Jornada 2', -750]]),
        ['prize', 'Jornada 2', 250],
        ['fee', 'Jornada 2', -250],
        ['prize', 'Jornada 1', 500],
        ['fee', 'Jornada 1', -250],
        ['paid', 'Jornada 1,Jornada 2', 500],
      ]);
      expect(lines.reduce((sum, line) => sum + line.cents, 0)).toBe(balances(conf, after).Ana);
    }
  });

  it('una jornada adelantada no se da por pagada: se descuenta del saldo', () => {
    const rounds = [
      round(1, { 1: 9 }),
      round(2, null, true),
      // Ya se ha jugado algún partido de la 3, antes que la 2.
      { ...round(3, null), date: at(3) },
    ];
    const players = prizePlayers([row(1, 'Ana'), row(2, 'Blas')]);
    const now = START + 5 * DAY;
    const perRound = { ...byRound, feeCents: 100, roundsPerPayment: 1, wallet: null };
    const before = { config: perRound, rounds, players, ended: false, now };
    const next = startWallet(before, withPaidKept(before, { ...perRound, wallet: WALLET }), [
      row(1, 'Ana'),
      row(2, 'Blas'),
    ]) as ReturnType<typeof config>;
    expect(next.wallet.from).toBe('Jornada 2');
    expect(next.wallet.opening).toBeNull();
    expect(balances(next, { rounds, players, ended: false, moves: [], now })).toEqual({
      Ana: -100,
      Blas: -100,
    });
  });

  it('sin premios antes, el saldo empieza donde se elige', () => {
    const next = startWallet(null, { ...byRound, fromRound: 'Jornada 3' }, rows);
    expect(next.wallet?.from).toBe('Jornada 3');
  });

  it('el bote que se enseña al elegirlo cuenta a todos', () => {
    const rounds = [round(1, null, true), round(2, null)];
    const input = season(rounds, [], START - DAY);
    expect(previewPeriod(input, null, { ...byRound, fromRound: null, wallet: null }).potCents).toBe(
      750,
    );
  });
});
