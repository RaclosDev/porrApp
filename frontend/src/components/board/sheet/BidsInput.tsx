import type { BoardSide } from '../../../services/endpoints/board';
import { bidPoints, correctionTitle, signed } from '../boardFormat';
import EntryButtons from './EntryButtons';
import KeptDraft from './KeptDraft';
import SideFaces from './SideFaces';
import { SideTotal } from './SideStatus';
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
    return { bid, made, points: bidPoints(bid, made) };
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
      <p className="board-round-title">
        {editing ? correctionTitle(match, editing) : `Ronda ${late.next}`}
      </p>
      {/* Las cabeceras son solo para la vista: cada casilla ya dice de quién es y qué pide. */}
      <p className="board-bid-head" aria-hidden="true">
        <span>Pide</span>
        <span>Hace</span>
      </p>
      <ul className="board-points-list board-bids">
        {match.sides.map((side) => {
          const result = round(side);
          return (
            <li
              key={side.id}
              className={
                !editing && match.state.leaderSideIds.includes(side.id) ? 'is-leader' : undefined
              }
            >
              <span className="board-points-name">
                <SideFaces side={side} size={32} />
                <span>
                  <span className="board-points-who">{label(side)}</span>
                  <span
                    className={`board-score-sub${result && result.points < 0 ? ' is-miss' : ''}`}
                  >
                    {result ? `${signed(result.points)} esta ronda` : ''}
                  </span>
                </span>
              </span>
              {!editing && <SideTotal match={match} side={side} label={label(side)} />}
              <span className="board-bid-fields">
                {(['bid', 'made'] as const).map((key) => (
                  <input
                    key={key}
                    className="glass-input board-small-input"
                    inputMode="numeric"
                    aria-label={`Bazas que ${key === 'bid' ? 'pide' : 'hace'} ${label(side)}`}
                    value={cells.text(side.id, key)}
                    placeholder="0"
                    readOnly={closed}
                    onChange={(event) => cells.set(side.id, key, event.target.value)}
                  />
                ))}
              </span>
            </li>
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
