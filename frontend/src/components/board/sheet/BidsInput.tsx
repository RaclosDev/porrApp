import type { BoardSide } from '../../../services/endpoints/board';
import { bidPoints, correctionTitle, signed } from '../boardFormat';
import EntryButtons from './EntryButtons';
import KeptDraft from './KeptDraft';
import PadSeat from './PadSeat';
import WrongCell from './WrongCell';
import { useEntryDraft } from './draft';
import { FROM_ZERO, parseUpTo, sendEntry, useCells } from './entryValues';
import { takenText, useLateRound } from './lateRound';
import { othersBusy, type EntryInputProps } from './sheetTypes';

/** Bazas pedidas: lo que pide y lo que hace cada uno; los puntos salen solos. */
export default function BidsInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone, closed } = props;
  const cells = useCells(props, parseUpTo);
  const round = (side: BoardSide) => {
    const bid = cells.value(side.id, 'bid');
    const made = cells.value(side.id, 'made');
    if (bid === null || made === null || Number.isNaN(bid + made)) return null;
    return { bid, made, points: bidPoints(bid, made, match.gameName) };
  };
  const complete = match.sides.every((side) => round(side) !== null);
  const values = match.sides.map((side) => {
    const result = round(side);
    return {
      sideId: side.id,
      points: result?.points ?? 0,
      won: false,
      extras: { bid: result?.bid ?? 0, made: result?.made ?? 0 },
    };
  });
  // A medias o con algo que no se entiende, no puede ser lo guardado.
  const draft = useEntryDraft(props, cells.all, complete ? values : []);
  const late = useLateRound(props, draft.written);
  const notice = draft.notice ?? (late.late ? `${takenText(match)}.` : null);
  const clear = () => {
    cells.reset();
    draft.done();
  };
  if (draft.hidden) return null;
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className={editing ? 'board-round-title' : 'sr-only'}>
        {editing ? correctionTitle(match, editing) : `Ronda ${late.next}`}
      </p>
      <ul className="board-pad is-rows">
        {match.sides.map((side) => {
          const result = round(side);
          return (
            <PadSeat key={side.id} match={match} side={side} label={label(side)} live={!editing}>
              <span className="board-pad-pair">
                {(['bid', 'made'] as const).map((key) => (
                  <label key={key}>
                    <span>{key === 'bid' ? 'Pide' : 'Hace'}</span>
                    <input
                      className="board-pad-input"
                      inputMode="numeric"
                      aria-label={`Bazas que ${key === 'bid' ? 'pide' : 'hace'} ${label(side)}`}
                      value={cells.text(side.id, key)}
                      placeholder="0"
                      readOnly={closed}
                      onChange={(event) => cells.set(side.id, key, event.target.value)}
                    />
                  </label>
                ))}
              </span>
              <span className={`board-pad-round${result && result.points < 0 ? ' is-miss' : ''}`}>
                {result ? signed(result.points) : ''}
              </span>
            </PadSeat>
          );
        })}
      </ul>
      <WrongCell text={cells.wrong} allowed={FROM_ZERO} />
      {notice && <KeptDraft text={notice} onClear={onDone ?? clear} />}
      {!closed && (
        <EntryButtons
          saveLabel="Apuntar ronda"
          editing={!!editing}
          disabled={(editing ? actions.busy : othersBusy(actions)) || !complete}
          onSave={async () => {
            if (late.doubtful() && !(await late.confirm())) return;
            if (editing) return void (await sendEntry(props, values, clear));
            const written = cells.all;
            const back = late.mark();
            await late.track(() =>
              draft.send({ number: late.next, values }, clear, () => {
                cells.put(written);
                back();
              }),
            );
          }}
          onCancel={onDone}
        />
      )}
    </section>
  );
}
