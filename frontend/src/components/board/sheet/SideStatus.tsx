import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import ShownTotal from '../ShownTotal';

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

/** Lo que le falta a un lado o en qué puesto ha caído. */
export default function SideStatus({ match, side }: Props) {
  const mode = match.rules.mode ?? null;
  const own = stateOf({ match, side });
  return (
    <span className="board-score-sub">
      {match.sheet === 'SETS' && own && (
        <>
          {own.current}
          {match.rules.setPoints ? ` / ${match.rules.setPoints}` : ''}
        </>
      )}
      {mode === 'ELIMINATION' && own?.eliminated && `${own.placement}.º puesto`}
      {mode === 'COUNTDOWN' && own?.eliminated && 'Fuera'}
      {!mode && match.sheet === 'ROUND_POINTS' && own?.eliminated && 'Fuera'}
      {!mode &&
        match.sheet === 'ROUND_POINTS' &&
        !own?.eliminated &&
        own?.toTarget !== null &&
        own?.toTarget !== undefined &&
        (match.rules.atTarget === 'OUT'
          ? `Quedan ${own.toTarget}`
          : own.toTarget > 0
            ? `Faltan ${own.toTarget}`
            : '¡Objetivo!')}
    </span>
  );
}
