import type { BoardSide } from '../../../services/endpoints/board';
import { bidPoints, correctionTitle, signed } from '../boardFormat';
import EntryButtons from './EntryButtons';
import KeptDraft from './KeptDraft';
import SideFaces from './SideFaces';
import WrongCell from './WrongCell';
import { sendEntry, useCells } from './entryValues';
import { takenText, useLateRound } from './lateRound';
import type { EntryInputProps } from './sheetTypes';

/** Bazas pedidas: lo que pide y lo que hace cada uno; los puntos salen solos. */
export default function BidsInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone } = props;
  const cells = useCells(match, editing);
  const late = useLateRound(props, cells.any);
  const round = (side: BoardSide) => {
    const bid = cells.value(side.id, 'bid');
    const made = cells.value(side.id, 'made');
    if (bid === null || made === null || Number.isNaN(bid + made)) return null;
    return { bid, made, points: bidPoints(bid, made) };
  };
  const complete = match.sides.every((side) => round(side) !== null);
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="field-label">
        {editing ? correctionTitle(match, editing) : `Ronda ${match.entries.length + 1}`}
      </p>
      <ul className="board-points-list board-bids">
        {match.sides.map((side) => {
          const result = round(side);
          return (
            <li key={side.id}>
              <span className="board-points-name">
                <SideFaces side={side} size={32} />
                <span>{label(side)}</span>
              </span>
              <span className="board-bid-fields">
                {(['bid', 'made'] as const).map((key) => (
                  <label key={key}>
                    <span>{key === 'bid' ? 'Pide' : 'Hace'}</span>
                    <input
                      className="glass-input board-small-input"
                      inputMode="numeric"
                      aria-label={`Bazas que ${key === 'bid' ? 'pide' : 'hace'} ${label(side)}`}
                      value={cells.text(side.id, key)}
                      onChange={(event) =>
                        cells.set(side.id, key, event.target.value.replace('-', ''))
                      }
                    />
                  </label>
                ))}
                <strong
                  className={`board-bid-points${result && result.points < 0 ? ' is-miss' : ''}`}
                >
                  {result ? signed(result.points) : '·'}
                </strong>
              </span>
            </li>
          );
        })}
      </ul>
      <WrongCell text={cells.wrong} />
      {late.late && <KeptDraft text={`${takenText(match)}.`} onClear={cells.reset} />}
      <EntryButtons
        saveLabel="Apuntar ronda"
        editing={!!editing}
        disabled={actions.busy || !complete}
        onSave={async () => {
          if (late.doubtful() && !(await late.confirm())) return;
          await sendEntry(
            props,
            match.sides.map((side) => {
              const result = round(side);
              return {
                sideId: side.id,
                points: result?.points ?? 0,
                won: false,
                extras: { bid: result?.bid ?? 0, made: result?.made ?? 0 },
              };
            }),
            cells.reset,
          );
        }}
        onCancel={onDone}
      />
    </section>
  );
}
