import type { ReactNode } from 'react';
import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import { isSingleShot } from '../boardFormat';
import Crown from './Crown';
import SideFaces from './SideFaces';
import SideStatus, { SideTotal } from './SideStatus';

/** Quienes van primero; si todos van igual, nadie. */
export const aheadIn = (match: BoardMatch) =>
  match.entries.length > 0 && match.state.leaderSideIds.length < match.sides.length
    ? match.state.leaderSideIds
    : [];

/** Un sitio de la mesa donde se apunta: la cara, cómo va y debajo su casilla. */
export default function PadSeat({
  match,
  side,
  label,
  live,
  out,
  children,
}: {
  match: BoardMatch;
  side: BoardSide;
  label: string;
  /** Apuntando lo siguiente (no corrigiendo): se ve lo que lleva y quién va primero. */
  live: boolean;
  out?: boolean;
  children: ReactNode;
}) {
  const counted = live && !isSingleShot(match.sheet, match.rules);
  const ahead = counted && aheadIn(match).includes(side.id);
  return (
    <li className={[ahead && 'is-leader', out && 'is-out'].filter(Boolean).join(' ') || undefined}>
      <span className="board-pad-face">
        {ahead && <Crown />}
        <SideFaces side={side} size={side.playerIds.length > 1 ? 36 : 44} />
      </span>
      <span className="board-pad-name">{label}</span>
      {counted && (
        <>
          <SideTotal match={match} side={side} label={label} />
          <SideStatus match={match} side={side} />
        </>
      )}
      {children}
    </li>
  );
}
