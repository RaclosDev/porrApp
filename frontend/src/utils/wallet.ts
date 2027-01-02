/**
 * Saldo de cada persona en una liga que se paga por jornadas: lo que ha puesto, menos lo que cuesta cada jornada
 * empezada, más lo que gana. Todo en céntimos enteros. Sin React ni red.
 */
import type { MatchdayPoints, ParticipantScore } from '../types/api';
import type { CashMove, PrizesConfig, Wallet } from '../services/endpoints/prizes';
import { openingCents, periodCents, walletCents, wonIn } from './walletCents';
import {
  excludedAt,
  keptPeriods,
  prizePeriods,
  splitEven,
  type PrizeInput,
  type PrizePeriod,
  type PrizePlayer,
} from './prizes';

export interface WalletRow {
  player: PrizePlayer;
  cents: number;
  /** Jornadas por jugar que cubre el saldo. */
  covers: number;
  /** Cubre todas las que quedan con premio. */
  toTheEnd: boolean;
  /** No juega los botes desde la próxima jornada, aunque siga en la liga. */
  paused: boolean;
  /** Ya no está en la liga. */
  gone: boolean;
}

/** Jornadas del saldo que aún no han empezado. */
export const roundsAhead = (periods: PrizePeriod[]) =>
  periods.filter((period) => period.fromWallet && period.status === 'upcoming').length;

/** La primera jornada del saldo sin empezar: desde ella se pausa a alguien o vuelve a jugar. */
export const nextRound = (periods: PrizePeriod[]) =>
  periods.find((period) => period.fromWallet && period.status === 'upcoming');

/**
 * Pausa a alguien, o lo devuelve, en todas las jornadas sin empezar. Las empezadas no cambian, tampoco una que se
 * haya adelantado: esa cuota ya ha salido de su saldo. Null si no queda ninguna o si no jugaría nadie.
 */
export function setPaused(input: PrizeInput, key: string, paused: boolean): PrizesConfig | null {
  const { config, rounds } = input;
  const periods = prizePeriods(input);
  const next = nextRound(periods);
  if (!next) return null;
  const excluded = { ...config.excluded };
  for (const period of periods.slice(periods.indexOf(next))) {
    const out = excludedAt(config, rounds, period.key);
    if (period.status === 'upcoming') {
      if (paused) out.add(key);
      else out.delete(key);
      if (period.eligible.every((player) => out.has(player.key))) return null;
    }
    excluded[period.key] = [...out];
  }
  return { ...config, excluded };
}

/** El saldo de cada uno; quien debe, delante, y luego de menos a más. Quien se fue sale si queda algo por saldar. */
export function walletRows(
  config: PrizesConfig & { wallet: Wallet },
  periods: PrizePeriod[],
  players: PrizePlayer[],
  moves: CashMove[],
  rounds: MatchdayPoints[],
): WalletRow[] {
  const ahead = roundsAhead(periods);
  const next = nextRound(periods);
  const out = next ? excludedAt(config, rounds, next.key) : new Set<string>();
  // Si se fue y ha vuelto, sale una vez y como está ahora: va delante.
  const everyone = new Map<string, PrizePlayer>();
  for (const player of players) if (!everyone.has(player.key)) everyone.set(player.key, player);
  return [...everyone.values()]
    .map((player) => {
      const cents = walletCents(config.wallet, player.key, periods, moves);
      const covers = Math.min(ahead, Math.max(0, Math.floor(cents / config.feeCents)));
      const gone = Boolean(player.points);
      return {
        player,
        cents,
        covers,
        toTheEnd: ahead > 0 && covers === ahead,
        paused: !gone && out.has(player.key),
        gone,
      };
    })
    .filter((row) => !row.gone || row.cents !== 0)
    .sort((a, b) => a.cents - b.cents || a.player.name.localeCompare(b.player.name, 'es'));
}

export interface WalletLine {
  id: string;
  /** `paid` y `payout`: lo que puso y cobró en un pago de antes de llevar saldos. */
  kind: 'cash' | 'fee' | 'prize' | 'opening' | 'paid' | 'payout';
  cents: number;
  /** Jornadas del pago, en la cuota y el premio. */
  labels: string[];
  /** El apunte, si es dinero que ha entrado o salido. */
  move?: CashMove;
}

/**
 * Un pago de antes de llevar saldos, jornada a jornada: lo que puso, lo que costó cada una y lo que ganó. Suma
 * lo mismo que `periodCents`: lo que no pasa al saldo sale también como cobrado.
 */
function earlierLines(
  wallet: Wallet,
  key: string,
  period: PrizePeriod,
  startOf: (label: string) => number,
  endOf: (label: string) => number,
): (WalletLine & { time: number })[] {
  const { labels, feeCents } = period;
  if (period.status === 'upcoming' || !labels.length) return [];
  if (!period.players.some((player) => player.key === key)) return [];
  const id = (kind: string, label = period.key) => `${kind}-${label}`;
  const fees = splitEven(feeCents, labels.length);
  const lines: (WalletLine & { time: number })[] = labels.map((label, index) => ({
    id: id('fee', label),
    kind: 'fee',
    cents: -fees[index],
    labels: [label],
    time: startOf(label),
  }));
  // A la misma hora que la primera jornada: detrás de ella, porque salen de lo último a lo primero.
  lines.push({
    id: id('paid'),
    kind: 'paid',
    cents: feeCents,
    labels,
    time: startOf(labels[0]),
  });
  const { prize } = periodCents(wallet, key, period);
  const won = wonIn(period, key);
  if (!wallet.prizesToWallet || !won) return lines;
  if (won !== prize)
    lines.push({
      id: id('payout'),
      kind: 'payout',
      cents: prize - won,
      labels,
      time: Math.max(...labels.map(endOf)),
    });
  for (const award of [...period.rounds, ...(period.final ? [period.final] : [])]) {
    const cents = award.winners.find((winner) => winner.player.key === key)?.cents;
    if (award.status !== 'done' || !cents) continue;
    lines.push({
      id: id('prize', award.label || `final-${period.key}`),
      kind: 'prize',
      cents,
      labels: award.label ? [award.label] : labels,
      time: award.label ? endOf(award.label) : Math.max(...labels.map(endOf)),
    });
  }
  return lines;
}

/** Todo lo que ha movido el saldo de una persona, de lo último a lo primero. */
export function walletLines(
  wallet: Wallet,
  key: string,
  periods: PrizePeriod[],
  rounds: MatchdayPoints[],
  moves: CashMove[],
): WalletLine[] {
  const startOf = (label: string) =>
    Date.parse(rounds.find((round) => round.label === label)?.date ?? '') || 0;
  const endOf = (label: string) =>
    Date.parse(rounds.find((round) => round.label === label)?.endDate ?? '') || startOf(label);
  const lines: (WalletLine & { time: number })[] = [];
  const opening = openingCents(wallet, key);
  if (opening) lines.push({ id: 'opening', kind: 'opening', cents: opening, labels: [], time: 0 });
  for (const period of periods) {
    if (!period.fromWallet) {
      lines.push(...earlierLines(wallet, key, period, startOf, endOf));
      continue;
    }
    const { fee, prize } = periodCents(wallet, key, period);
    const { labels } = period;
    if (fee)
      lines.push({
        id: `fee-${period.key}`,
        kind: 'fee',
        cents: fee,
        labels,
        time: startOf(period.key),
      });
    if (prize)
      lines.push({
        id: `prize-${period.key}`,
        kind: 'prize',
        cents: prize,
        labels,
        time: endOf(labels.at(-1) ?? ''),
      });
  }
  for (const move of moves.filter((item) => item.key === key))
    lines.push({
      id: `cash-${move.id}`,
      kind: 'cash',
      cents: move.cents,
      labels: [],
      move,
      time: Date.parse(move.at),
    });
  return lines.sort((a, b) => b.time - a.time).map(({ time: _time, ...line }) => line);
}

/**
 * Empieza con el saldo sin tocar lo ya jugado. Los pagos anteriores se quedan con quien los jugó; quien había
 * pagado el que está en curso, si es de varias jornadas, empieza con ese dinero, porque sus jornadas se descuentan ahora una a una.
 *
 * @param before lo guardado hasta ahora, con sus jornadas; null si la liga no tenía premios
 * @param next   los ajustes nuevos, con su saldo sin empezar
 * @param rows   la clasificación entera, también quien no ha pagado: desde ahora todos tienen saldo
 */
export function startWallet(
  before: PrizeInput | null,
  next: PrizesConfig,
  rows: Pick<ParticipantScore, 'id' | 'userId'>[],
): PrizesConfig {
  if (!next.wallet || before?.config.wallet) return next;
  if (!before) return { ...next, wallet: { ...next.wallet, from: next.fromRound, opening: null } };
  const periods = prizePeriods(before);
  const { last, ahead } = keptPeriods(periods);
  const indexOf = (label: string | null | undefined) =>
    before.rounds.findIndex((round) => round.label === label);
  const start = last ? indexOf(last.labels.at(-1)) + 1 : Math.max(0, indexOf(next.fromRound));
  const from = before.rounds[start]?.label ?? null;
  const everyone = rows.map((row) => (row.userId != null ? `u${row.userId}` : `p${row.id}`));
  const excluded = { ...next.excluded };
  // Quien no ponía dinero ahora sigue sin ponerlo, salvo que fuera por no haber pagado.
  if (from) {
    const inForce = periods.filter((period) => indexOf(period.key) <= start).at(-1) ?? periods[0];
    const playing = new Set(inForce.players.map((player) => player.key));
    excluded[from] ??= inForce.eligible
      .map((player) => player.key)
      .filter((key) => !playing.has(key));
  }
  for (const period of [...(last ? periods.slice(0, periods.indexOf(last) + 1) : []), ...ahead]) {
    const played = new Set(period.players.map((player) => player.key));
    const out = new Set([...everyone, ...period.eligible.map((player) => player.key)]);
    excluded[period.key] = [...out].filter((key) => !played.has(key));
  }
  // De una sola jornada no se sabe si ya la habían dado: «pagado» pudo ser por las anteriores. Y una que se
  // adelanta, con otras por empezar antes, tampoco está cobrada.
  const following = periods.find((period) => !period.apart && indexOf(period.key) >= start);
  const inCourse =
    following?.status === 'live' && following.labels.length > 1 ? following : undefined;
  return {
    ...next,
    excluded,
    wallet: {
      ...next.wallet,
      from,
      opening: inCourse
        ? { cents: inCourse.feeCents, keys: inCourse.players.map((player) => player.key) }
        : null,
    },
  };
}
