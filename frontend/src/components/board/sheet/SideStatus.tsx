import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import ShownTotal from '../ShownTotal';
import { signed } from '../boardFormat';

interface Props {
  match: BoardMatch;
  side: BoardSide;
}

const stateOf = ({ match, side }: Props) =>
  match.state.sides.find((item) => item.sideId === side.id);

/** La cifra de un lado, en grande. */
export function SideTotal({ match, side, label }: Props & { label: string }) {
  const own = stateOf({ match, side });
  const falling = match.rules.mode === 'ELIMINATION';
  return (
    <span
      className={`board-score-total${falling ? ' is-word' : ''}`}
      aria-label={`${label}: ${own?.total ?? 0}`}
    >
      {falling ? (
        own?.eliminated ? (
          'Fuera'
        ) : (
          'En pie'
        )
      ) : (
        <ShownTotal rules={match.rules} total={own?.total ?? 0} />
      )}
    </span>
  );
}

/** Lo que le falta a un lado, a cuánto está del primero o en qué puesto ha caído. */
export default function SideStatus({ match, side }: Props) {
  const mode = match.rules.mode ?? null;
  const own = stateOf({ match, side });
  const leading = match.state.sides.find((item) => match.state.leaderSideIds.includes(item.sideId));
  const diff =
    (!mode || mode === 'BIDS') &&
    match.sheet === 'ROUND_POINTS' &&
    leading &&
    own &&
    !match.state.leaderSideIds.includes(side.id)
      ? own.total - leading.total
      : 0;
  return (
    <span className="board-score-sub">
      {match.sheet === 'SETS' && own && (
        <>
          {own.current}
          {match.rules.setPoints ? ` / ${match.rules.setPoints}` : ''} en este juego
        </>
      )}
      {mode === 'ELIMINATION' && own?.eliminated && `${own.placement}.º puesto`}
      {mode === 'COUNTDOWN' && (own?.eliminated ? 'Fuera' : `de ${match.rules.start ?? '?'}`)}
      {!mode && match.sheet === 'ROUND_POINTS' && own?.eliminated && 'Fuera'}
      {!mode &&
        match.sheet === 'ROUND_POINTS' &&
        !own?.eliminated &&
        own?.toTarget !== null &&
        own?.toTarget !== undefined &&
        (match.rules.atTarget === 'OUT'
          ? `Le quedan ${own.toTarget}`
          : own.toTarget > 0
            ? `Le faltan ${own.toTarget}`
            : '¡Objetivo!')}
      {(match.sheet === 'ROUND_WINS' || match.sheet === 'VERSUS') &&
        match.rules.target &&
        own &&
        `de ${match.rules.target}`}
      {diff !== 0 && <span className="board-diff">{signed(diff)}</span>}
    </span>
  );
}
