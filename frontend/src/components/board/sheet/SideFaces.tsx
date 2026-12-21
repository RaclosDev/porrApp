import type { BoardSide } from '../../../services/endpoints/board';
import { RosterAvatar } from '../../RosterFaces';

/** Las caras de quienes van en un lado. */
export default function SideFaces({ side, size }: { side: BoardSide; size: number }) {
  return (
    <span className="board-score-faces">
      {side.playerIds.map((id, index) => (
        <RosterAvatar key={id} playerId={id} name={side.playerNames[index] ?? '?'} size={size} />
      ))}
    </span>
  );
}
