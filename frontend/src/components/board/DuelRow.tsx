import { Link } from 'react-router-dom';
import { boardMatchLink } from './boardRoutes';
import type { BoardMatchSummary } from '../../services/endpoints/board';
import { RosterAvatar } from '../RosterFaces';
import { sideName } from './boardFormat';

/** Una partida de dos: un lado a cada extremo y el marcador en medio. */
export default function DuelRow({
  match,
  names,
  // Emparejada y sin un solo apunte, todavía no se está jugando.
  live = match.entries > 0 ? 'En juego' : 'Por jugar',
}: {
  match: BoardMatchSummary;
  names: Map<number, string>;
  /** Lo que va en medio mientras se juega. */
  live?: string;
}) {
  return (
    <Link to={boardMatchLink(match.id)} className="board-duel">
      {match.sides.map((side, index) => (
        <span
          key={side.id}
          className={`board-duel-side${side.placement === 1 && match.status === 'FINISHED' ? ' is-winner' : ''}${index === 1 ? ' is-right' : ''}`}
        >
          <span className="board-score-faces">
            {side.playerIds.map((id) => (
              <RosterAvatar key={id} playerId={id} name={names.get(id) ?? '?'} size={36} />
            ))}
          </span>
          <span className="board-duel-name">{sideName(side, names)}</span>
        </span>
      ))}
      <strong
        className={`board-duel-score${match.status === 'PLAYING' ? (live === 'vs' ? ' is-vs' : ' is-live') : ''}`}
      >
        {match.status === 'PLAYING' ? live : match.sides.map((side) => side.total).join(' - ')}
      </strong>
    </Link>
  );
}
