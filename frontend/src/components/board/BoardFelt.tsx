import type { ReactNode } from 'react';
import PokerFreeTable from '../poker/PokerFreeTable';
import BoardScene from './BoardScene';

/** Una cifra pintada en la pared, a un lado del dibujo. */
export interface WallFact {
  label: string;
  value: ReactNode;
  /** Un nombre largo: letra menor y hasta dos líneas. */
  small?: boolean;
}

/** La mesa de juegos: la misma tarjeta que la del póker, con su tapete azul y su dibujo. */
export default function BoardFelt({
  heading,
  game,
  facts,
  corner,
  children,
}: {
  heading: ReactNode;
  /** El juego que se está jugando, que sustituye al dado del dibujo. */
  game?: string;
  facts?: [WallFact, WallFact];
  corner?: ReactNode;
  children: ReactNode;
}) {
  const side = ({ label, value, small }: WallFact) => (
    <dl className="poker-wall-metric">
      <dt>{label}</dt>
      <dd className={`board-wall-leader${small ? ' is-tied' : ''}`}>{value}</dd>
    </dl>
  );
  return (
    <PokerFreeTable
      className="poker-next-card board-table-card"
      scene={<BoardScene className="poker-empty-crupier" game={game} />}
      heading={heading}
      title={null}
      sides={facts && [side(facts[0]), side(facts[1])]}
      corner={corner}
    >
      {children}
    </PokerFreeTable>
  );
}
