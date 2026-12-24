import { expect, it } from 'vitest';
import {
  fullPrizes,
  pokerStandings,
  settlements,
  type Payment,
} from '../../components/poker/pokerFormat';
import { pointsByEntries, suggestPayouts } from '../../components/poker/pokerPayouts';
import { draftPrizes, type PrizeDraft } from '../../components/poker/PokerPrizeShares';
import { closingStandings } from '../../components/poker/live/liveTable';
import type { PokerSession, PokerSettings } from '../../services/endpoints/poker';

/** Azar con semilla fija (mulberry32): si algo falla, falla siempre igual. */
function dice(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (max: number) => Math.floor(next() * max);
  const pick = <T>(list: readonly T[]) => list[upTo(list.length)];
  return { upTo, pick };
}
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const PRICES = [0, 1, 333, 500, 999, 1000, 1250, 2000, 1_000_000];

function randomDraft({ upTo, pick }: ReturnType<typeof dice>, players: number, pot: number) {
  const places = 1 + upTo(players);
  const mode = pick(['percent', 'amount'] as const);
  const values = Array.from({ length: places }, () =>
    mode === 'percent' ? 1 : 1 + upTo(Math.max(1, Math.floor(pot / places))),
  );
  if (mode === 'percent') for (let i = places; i < 100; i++) values[upTo(places)] += 1;
  return { mode, values } satisfies PrizeDraft;
}

/** Un torneo cerrado como lo cierra la web: gana uno, pactan sin contar o cuentan las fichas. */
function randomClosed(random: ReturnType<typeof dice>, id: number): PokerSession {
  const { upTo, pick } = random;
  const players = 2 + upTo(13);
  const [buyInCents, rebuyCents, addOnCents] = [pick(PRICES), pick(PRICES), pick(PRICES)];
  const entries = Array.from({ length: players }, (_, index) => ({
    playerId: index + 1,
    name: `J${index + 1}`,
    rebuys: upTo(4),
    addOns: upTo(2),
  }));
  const paid = (entry: (typeof entries)[number]) =>
    buyInCents + entry.rebuys * rebuyCents + entry.addOns * addOnCents;
  const potCents = sum(entries.map(paid));
  const counted = pick([true, false]);
  // Contar las fichas de muchos es lento (ICM): con cinco ya salen todos los casos.
  const alive = pick([1, 1, 2, 3, counted ? 5 : players]);
  const order = [...entries].sort(() => upTo(3) - 1).map(({ playerId }) => playerId);
  const eliminations = order.slice(Math.min(alive, players));
  const survivors = entries.filter(({ playerId }) => !eliminations.includes(playerId));
  const draft = randomDraft(random, players, potCents);
  const fits = draft.mode === 'percent' || sum(draft.values) <= potCents;
  const prizes = fits ? draftPrizes(draft, potCents) : [potCents];
  const settings = { buyInCents, prizeShares: [100] } as PokerSettings;
  const session = { id, date: '2026-12-01', settings, entries, eliminations, prizes, potCents };
  const standings = closingStandings(
    session as unknown as PokerSession,
    survivors.map((entry) => ({ entry, chips: counted ? upTo(5) * 1000 : 0 })),
    survivors.length > 1,
  );
  const points = pointsByEntries(players, prizes.length);
  const payouts = suggestPayouts(standings, prizes, {
    step: pick([1, 50, 100, 500, 1000]),
    money: counted ? 'ICM' : 'EQUAL',
    points: counted ? pick(['ICM', 'EQUAL'] as const) : 'EQUAL',
    prizePoints: points,
    fixed: draft.mode === 'amount' && fits,
    forPlaying: 1,
  });
  // Los puntos por puesto nunca se reparten de más; partidos entre empatados se pierde menos de uno.
  const given = sum(payouts.map((row) => row.points)) - players;
  expect(given).toBeLessThanOrEqual(sum(points) + 1e-6);
  expect(given).toBeGreaterThan(sum(points) - 1);
  return {
    ...session,
    results: standings.map((row, index) => {
      const entry = entries.find(({ playerId }) => playerId === row.playerId)!;
      return { ...entry, place: row.place, paidCents: paid(entry), ...payouts[index] };
    }),
    leftoverCents: potCents - sum(payouts.map((row) => row.prizeCents)),
  } as unknown as PokerSession;
}

const random = dice(20261224);
const history = Array.from({ length: 1500 }, (_, index) => randomClosed(random, index + 1));

/** Lo que tiene cada uno tras hacer los pagos: a cero si el torneo queda saldado. */
function balances(results: PokerSession['results'], payments: Payment[]) {
  const balance = new Map(results.map((row) => [row.playerId, row.paidCents - row.prizeCents]));
  for (const { fromId, toId, cents } of payments) {
    if (fromId !== null) balance.set(fromId, balance.get(fromId)! - cents);
    if (toId !== null) balance.set(toId, balance.get(toId)! + cents);
  }
  return [...balance.values()];
}

it('lo que se propone al cerrar nunca pasa del bote y nadie cobra céntimos partidos', () => {
  for (const { id, results, leftoverCents } of history) {
    expect(leftoverCents, `torneo ${id}`).toBeGreaterThanOrEqual(0);
    for (const { prizeCents } of results) {
      expect(Number.isInteger(prizeCents) && prizeCents >= 0, `torneo ${id}`).toBe(true);
    }
  }
});

it('«Quién paga a quién» deja a todos a cero, con el sobrante o lo que falta a la vista', () => {
  for (const session of history) {
    // La mitad, con premios puestos a mano: también por encima del bote.
    const results = session.results.map((row) => ({
      ...row,
      prizeCents: session.id % 2 ? row.prizeCents : random.upTo(5000),
    }));
    const payments = settlements(results);
    const leftover = session.potCents - sum(results.map((row) => row.prizeCents));
    expect(balances(results, payments).every((cents) => cents === 0)).toBe(true);
    expect(payments.every(({ cents }) => Number.isInteger(cents) && cents > 0)).toBe(true);
    const between = (key: 'fromId' | 'toId') =>
      sum(payments.filter((payment) => payment[key] === null).map(({ cents }) => cents));
    expect(between('toId') - between('fromId'), `torneo ${session.id}`).toBe(leftover);
    expect(Math.min(between('toId'), between('fromId'))).toBe(0);
    const uneven = results.filter((row) => row.prizeCents !== row.paidCents).length;
    expect(payments.length).toBeLessThanOrEqual(uneven);
  }
});

it('los totales de Datos son la suma de los torneos, y borrar uno solo quita lo suyo', () => {
  const totals = (sessions: PokerSession[]) => {
    const rows = pokerStandings(sessions);
    return {
      paid: sum(rows.map((row) => row.paid)),
      prizes: sum(rows.map((row) => row.prizes)),
      points: Math.round(sum(rows.map((row) => row.points)) * 100),
      played: sum(rows.map((row) => row.played)),
      rebuys: sum(rows.map((row) => row.rebuys)),
    };
  };
  const byHand = (sessions: PokerSession[]) => ({
    paid: sum(sessions.map((session) => session.potCents)),
    prizes: sum(
      sessions.map((session) => {
        const handed = sum(session.results.map((row) => row.prizeCents));
        // Si no se repartió nada, tampoco hay a quién sumarle el sobrante.
        return handed > 0 ? session.potCents : 0;
      }),
    ),
    points: sum(
      sessions.map((session) => Math.round(sum(session.results.map((row) => row.points!)) * 100)),
    ),
    played: sum(sessions.map((session) => session.results.length)),
    rebuys: sum(sessions.flatMap((session) => session.results.map((row) => row.rebuys))),
  });
  expect(totals(history)).toEqual(byHand(history));
  for (let index = 0; index < 100; index++) {
    const league = history.slice(index * 10, index * 10 + 10);
    const rest = league.filter((_, position) => position !== index % 10);
    expect(totals(rest)).toEqual(byHand(rest));
    const before = new Map(pokerStandings(league).map((row) => [row.playerId, row]));
    const after = new Map(pokerStandings(rest).map((row) => [row.playerId, row]));
    const gone = league[index % 10];
    const shares = fullPrizes(gone);
    for (const [playerId, row] of before) {
      const played = gone.results.find((result) => result.playerId === playerId);
      expect(row.prizes - (after.get(playerId)?.prizes ?? 0)).toBe(shares.get(playerId) ?? 0);
      expect(row.paid - (after.get(playerId)?.paid ?? 0)).toBe(played?.paidCents ?? 0);
    }
  }
});
