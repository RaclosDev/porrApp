import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import { RosterAvatar } from '../../RosterFaces';
import { roundFieldsOf } from './entryValues';
import SideStatus, { SideTotal } from './SideStatus';

interface Props {
  match: BoardMatch;
  names: Map<number, string>;
  label: (side: BoardSide) => string;
}

/** Marcador de la partida en juego, con el líder y lo que le falta a cada uno. */
export default function SheetScore({ match, names, label }: Props) {
  const mode = match.rules.mode ?? null;
  const roundFields = roundFieldsOf(match);
  return (
    <ol className="board-score" aria-label="Marcador">
      {match.sides.map((side) => {
        const sideState = match.state.sides.find((item) => item.sideId === side.id);
        const leader = match.state.leaderSideIds.includes(side.id);
        return (
          <li
            key={side.id}
            className={`board-score-side${leader ? ' is-leader' : ''}${sideState?.eliminated ? ' is-out' : ''}`}
          >
            <span className="board-score-faces">
              {side.playerIds.map((id) => (
                <RosterAvatar
                  key={id}
                  playerId={id}
                  name={names.get(id) ?? '?'}
                  size={40}
                  zoomable
                />
              ))}
            </span>
            <span className="board-score-name">{label(side)}</span>
            <SideTotal match={match} side={side} label={label(side)} />
            <SideStatus match={match} side={side} />
            {mode !== 'BIDS' && Object.entries(sideState?.extras ?? {}).length > 0 && (
              <span className="board-score-extras">
                {Object.entries(sideState?.extras ?? {}).map(([key, amount]) => (
                  <span key={key}>
                    {roundFields.find((field) => field.key === key)?.label ?? key}: {amount}
                  </span>
                ))}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
