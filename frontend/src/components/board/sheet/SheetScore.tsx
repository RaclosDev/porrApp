import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import { RosterAvatar } from '../../RosterFaces';
import ShownTotal from '../ShownTotal';
import { signed } from '../boardFormat';
import { roundFieldsOf } from './entryValues';

interface Props {
  match: BoardMatch;
  names: Map<number, string>;
  label: (side: BoardSide) => string;
}

/** Marcador de la partida en juego, con el líder y lo que le falta a cada uno. */
export default function SheetScore({ match, names, label }: Props) {
  const mode = match.rules.mode ?? null;
  const roundFields = roundFieldsOf(match);
  const leaderTotal =
    match.state.sides.find((side) => match.state.leaderSideIds.includes(side.sideId))?.total ??
    null;
  return (
    <ol className="board-score" aria-label="Marcador">
      {match.sides.map((side) => {
        const sideState = match.state.sides.find((item) => item.sideId === side.id);
        const leader = match.state.leaderSideIds.includes(side.id);
        const diff =
          (!mode || mode === 'BIDS') &&
          match.sheet === 'ROUND_POINTS' &&
          leaderTotal !== null &&
          sideState &&
          !leader
            ? sideState.total - leaderTotal
            : null;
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
            <span
              className={`board-score-total${mode === 'ELIMINATION' ? ' is-word' : ''}`}
              aria-label={`${label(side)}: ${sideState?.total ?? 0}`}
            >
              {mode === 'ELIMINATION' ? (
                sideState?.eliminated ? (
                  'Fuera'
                ) : (
                  'En pie'
                )
              ) : (
                <ShownTotal rules={match.rules} total={sideState?.total ?? 0} />
              )}
            </span>
            <span className="board-score-sub">
              {match.sheet === 'SETS' && sideState && (
                <>
                  {sideState.current}
                  {match.rules.setPoints ? ` / ${match.rules.setPoints}` : ''} en este juego
                </>
              )}
              {mode === 'ELIMINATION' && sideState?.eliminated && `${sideState.placement}.º puesto`}
              {mode === 'COUNTDOWN' &&
                (sideState?.eliminated ? 'Fuera' : `de ${match.rules.start ?? '?'}`)}
              {!mode && match.sheet === 'ROUND_POINTS' && sideState?.eliminated && 'Fuera'}
              {!mode &&
                match.sheet === 'ROUND_POINTS' &&
                !sideState?.eliminated &&
                sideState?.toTarget !== null &&
                sideState?.toTarget !== undefined &&
                (match.rules.atTarget === 'OUT'
                  ? `Le quedan ${sideState.toTarget}`
                  : sideState.toTarget > 0
                    ? `Le faltan ${sideState.toTarget}`
                    : '¡Objetivo!')}
              {(match.sheet === 'ROUND_WINS' || match.sheet === 'VERSUS') &&
                match.rules.target &&
                sideState &&
                `de ${match.rules.target}`}
              {diff !== null && diff !== 0 && <span className="board-diff">{signed(diff)}</span>}
            </span>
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
