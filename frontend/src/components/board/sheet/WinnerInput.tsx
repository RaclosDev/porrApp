import { useState } from 'react';
import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import { correctionTitle, isSingleShot } from '../boardFormat';
import KeptDraft from './KeptDraft';
import RoundCounters, { CountersToggle } from './RoundCounters';
import SideFaces from './SideFaces';
import SideStatus, { SideTotal } from './SideStatus';
import { keptEntry, useEntryDraft } from './draft';
import { sendEntry, useCounters, type Counters } from './entryValues';
import { takenText, useLateRound } from './lateRound';
import { othersBusy, type EntryInputProps } from './sheetTypes';
import { useSendingSides } from './useSendingSides';

/** Un toque en quien gana: ganador, rondas ganadas y enfrentamientos al mejor de N. */
export default function WinnerInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone, closed } = props;
  const [before] = useState(() => keptEntry(props)?.value as Counters | undefined);
  const counters = useCounters(match, editing, before);
  const [extrasOpen, setExtrasOpen] = useState(counters.any);
  // Quién gana se guarda con el toque: lo que puede quedar a medias son los contadores.
  const extras = match.sides.map((side) => ({ sideId: side.id, extras: counters.of(side.id) }));
  const draft = useEntryDraft(props, counters.all, extras);
  const late = useLateRound(props, draft.written);
  const clear = () => {
    counters.reset();
    draft.done();
  };
  const sending = useSendingSides();
  // Las rondas van en fila: con una de camino ya se puede apuntar la de otro.
  const inLine = !editing && !isSingleShot(match.sheet, match.rules);
  const duel = match.sheet === 'VERSUS' && !match.rules.target;
  // Sin ganador es un empate: el cero de cada uno es lo que lo deja apuntado.
  const save = async (winner: number | null) => {
    if (late.doubtful(true) && !(await late.confirm())) return;
    const values = extras.map((own) => ({
      ...own,
      ...(winner === null ? { points: 0 } : {}),
      won: own.sideId === winner,
    }));
    if (winner === null || !inLine)
      return void (await late.track(() => sendEntry(props, values, clear)));
    await sending.run(winner, () =>
      late.track(() => draft.send({ number: late.next, values }, clear)),
    );
  };
  const scored = !editing && !isSingleShot(match.sheet, match.rules);
  const ahead =
    scored && match.state.leaderSideIds.length < match.sides.length
      ? match.state.leaderSideIds
      : [];
  const notice = draft.notice ?? (late.late ? `${takenText(match)}.` : null);
  if (draft.hidden) return null;
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="board-round-title">
        {editing && (!closed || onDone)
          ? correctionTitle(match, editing)
          : match.sheet === 'WINNER' || duel
            ? '¿Quién ha ganado?'
            : `¿Quién gana ${match.sheet === 'VERSUS' ? 'esta partida' : 'esta ronda'}?`}
      </p>
      <div className="board-winner-grid">
        {match.sides.map((side) => (
          <div key={side.id} className="board-winner-cell">
            <button
              type="button"
              className={`glass-btn board-winner-btn${ahead.includes(side.id) ? ' is-leader' : ''}`}
              aria-label={label(side)}
              disabled={
                (inLine ? othersBusy(actions) || sending.has(side.id) : actions.busy) || closed
              }
              onClick={(event) => {
                // Un doble toque apuntaría dos rondas.
                ignoreDoubleTap(event);
                void save(side.id);
              }}
            >
              <SideFaces side={side} size={52} />
              <span>{label(side)}</span>
              {scored && (
                <>
                  <SideTotal match={match} side={side} label={label(side)} />
                  <SideStatus match={match} side={side} />
                </>
              )}
            </button>
            {extrasOpen && (
              <RoundCounters
                match={match}
                sideId={side.id}
                sideName={label(side)}
                counters={counters}
                disabled={closed}
              />
            )}
          </div>
        ))}
      </div>
      {duel && (
        <button
          type="button"
          className="glass-btn board-draw-btn"
          disabled={actions.busy || closed}
          onClick={(event) => {
            ignoreDoubleTap(event);
            void save(null);
          }}
        >
          Empate
        </button>
      )}
      <CountersToggle
        match={match}
        open={extrasOpen}
        onToggle={() => setExtrasOpen((open) => !open)}
      />
      {notice && <KeptDraft text={notice} onClear={onDone ?? clear} />}
      {onDone && !closed && (
        <button type="button" className="glass-btn" onClick={onDone}>
          Cancelar
        </button>
      )}
    </section>
  );
}
