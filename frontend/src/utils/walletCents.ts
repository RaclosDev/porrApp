/** El saldo de una persona en una liga que se paga por jornadas. En céntimos enteros, sin React ni red. */
import type { CashMove, Wallet } from '../services/endpoints/prizes';
import type { PrizePeriod } from './prizes';

/** Lo que gana `key` en un pago ya decidido. */
export const wonIn = (period: PrizePeriod, key: string) =>
  [...period.rounds, ...(period.final ? [period.final] : [])]
    .filter((prize) => prize.status === 'done')
    .flatMap((prize) => prize.winners)
    .filter((winner) => winner.player.key === key)
    .reduce((sum, winner) => sum + winner.cents, 0);

export const openingCents = ({ opening }: Wallet, key: string) =>
  opening?.keys.includes(key) ? opening.cents : 0;

/** Lo que un pago mueve en el saldo de `key`: su cuota, si ya ha empezado, y lo que gana. */
export function periodCents(wallet: Wallet, key: string, period: PrizePeriod) {
  const plays =
    period.fromWallet &&
    period.status !== 'upcoming' &&
    period.players.some((player) => player.key === key);
  const counts = wallet.prizesToWallet && (period.fromWallet || wallet.carryPrizes);
  return { fee: plays ? -period.feeCents : 0, prize: counts ? wonIn(period, key) : 0 };
}

/** El saldo de `key` tras los pagos y apuntes dados. */
export function walletCents(
  wallet: Wallet,
  key: string,
  periods: PrizePeriod[],
  moves: CashMove[],
): number {
  const played = periods.reduce((sum, period) => {
    const { fee, prize } = periodCents(wallet, key, period);
    return sum + fee + prize;
  }, 0);
  return moves
    .filter((move) => move.key === key)
    .reduce((sum, move) => sum + move.cents, openingCents(wallet, key) + played);
}
