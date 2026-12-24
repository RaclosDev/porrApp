import type { BoardMatch } from '../../../services/endpoints/board';
import { takenText } from './lateRound';

/** Lo escrito era para una ronda que ya ha apuntado otro: se puede borrar o apuntar como la siguiente. */
export default function LateRoundNotice({
  match,
  onClear,
}: {
  match: BoardMatch;
  onClear: () => void;
}) {
  return (
    <p className="board-undo panel-in" role="status">
      <span>{takenText(match)}.</span>
      <button type="button" onClick={onClear}>
        Borrar lo escrito
      </button>
    </p>
  );
}
