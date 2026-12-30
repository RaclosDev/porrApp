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
    <ol className="board-points-list is-scored" aria-label="Marcador">
      {match.sides.map((side) => {
        const own = match.state.sides.find((item) => item.sideId === side.id);
        const leader = match.state.leaderSideIds.includes(side.id);
        const extras = mode === 'BIDS' ? [] : Object.entries(own?.extras ?? {});
        return (
          <li
            key={side.id}
            className={`${leader ? 'is-leader' : ''}${own?.eliminated ? ' is-out' : ''}`}
          >
            <span className="board-points-name">
              <span className="board-score-faces">
                {side.playerIds.map((id) => (
                  <RosterAvatar
                    key={id}
                    playerId={id}
                    name={names.get(id) ?? '?'}
                    size={36}
                    zoomable
                  />
                ))}
              </span>
              <span>
                <span className="board-points-who">{label(side)}</span>
                <SideStatus match={match} side={side} />
                {extras.length > 0 && (
                  <span className="board-score-sub">
                    {extras.map(([key, amount]) => (
                      <span key={key}>
                        {roundFields.find((field) => field.key === key)?.label ?? key}: {amount}
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </span>
            <SideTotal match={match} side={side} label={label(side)} />
          </li>
        );
      })}
    </ol>
  );
}
