import type {
  PokerAction,
  PokerCommandExtra,
  PokerSession,
} from '../../../services/endpoints/poker';
import type { clockAt } from '../pokerFormat';

export type LiveEntry = PokerSession['entries'][number];
export type LiveClock = ReturnType<typeof clockAt>;

/** Manda una orden a la mesa; resuelve true si se ha guardado. */
export type SendCommand = (
  action: PokerAction,
  playerId?: number,
  extra?: PokerCommandExtra,
) => Promise<boolean>;
