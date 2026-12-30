import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import { RosterAvatar } from '../../RosterFaces';
import { hasScore } from '../boardFormat';
import Crown from './Crown';
import SideStatus, { SideTotal } from './SideStatus';
import { roundFieldsOf } from './entryValues';

interface Props {
  match: BoardMatch;
  names: Map<number, string>;
  label: (side: BoardSide) => string;
}

/** El marcador sobre el tapete: la cara de cada uno, lo que lleva y la corona de quien va primero. */
export default function SheetScore({ match, names, label }: Props) {
  const counted = match.rules.mode === 'ELIMINATION' || hasScore(match);
  // Si todos van igual, nadie va primero.
  const ahead =
    match.entries.length > 0 && match.state.leaderSideIds.length < match.sides.length
      ? match.state.leaderSideIds
      : [];
  const roundFields = roundFieldsOf(match);
  return (
    <ol className="board-scoreline board-live-score" aria-label="Marcador">
      {match.sides.map((side) => {
        const own = match.state.sides.find((item) => item.sideId === side.id);
        const leader = ahead.includes(side.id);
        // Las bazas pedidas y hechas ya salen en los apuntes.
        const extras = match.rules.mode === 'BIDS' ? [] : Object.entries(own?.extras ?? {});
        return (
          <li
            key={side.id}
            className={
              [leader && 'is-leader', own?.eliminated && 'is-out'].filter(Boolean).join(' ') ||
              undefined
            }
          >
            <span className="board-scoreline-faces">
              {leader && <Crown />}
              {side.playerIds.map((id) => (
                <RosterAvatar
                  key={id}
                  playerId={id}
                  name={names.get(id) ?? '?'}
                  size={44}
                  zoomable
                />
              ))}
            </span>
            <span className="board-scoreline-name">{label(side)}</span>
            {counted && (
              <>
                <SideTotal match={match} side={side} label={label(side)} />
                <SideStatus match={match} side={side} />
              </>
            )}
            {extras.map(([key, amount]) => (
              <span key={key} className="board-score-sub">
                {roundFields.find((field) => field.key === key)?.label ?? key}: {amount}
              </span>
            ))}
          </li>
        );
      })}
    </ol>
  );
}
