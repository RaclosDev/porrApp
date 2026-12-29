import { useState } from 'react';
import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import { correctionTitle } from '../boardFormat';
import KeptDraft from './KeptDraft';
import RoundCounters from './RoundCounters';
import SideFaces from './SideFaces';
import { keptEntry, useEntryDraft } from './draft';
import { sendEntry, useCounters, type Counters } from './entryValues';
import { takenText, useLateRound } from './lateRound';
import type { EntryInputProps } from './sheetTypes';

/** Un toque en quien gana: ganador, rondas ganadas y enfrentamientos al mejor de N. */
export default function WinnerInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone, closed } = props;
  const [before] = useState(() => keptEntry(props)?.value as Counters | undefined);
  const counters = useCounters(match, editing, before);
  // Quién gana se guarda con el toque: lo que puede quedar a medias son los contadores.
  const extras = match.sides.map((side) => ({ sideId: side.id, extras: counters.of(side.id) }));
  const draft = useEntryDraft(props, counters.all, extras);
  const late = useLateRound(props, draft.written);
  const clear = () => {
    counters.reset();
    draft.done();
  };
  const save = async (winner: number) => {
    if (late.doubtful(true) && !(await late.confirm())) return;
    await late.track(() =>
      sendEntry(
        props,
        extras.map((own) => ({ ...own, won: own.sideId === winner })),
        clear,
      ),
    );
  };
  const notice = draft.notice ?? (late.late ? `${takenText(match)}.` : null);
  if (draft.hidden) return null;
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="field-label">
        {editing && (!closed || onDone)
          ? correctionTitle(match, editing)
          : match.sheet === 'WINNER'
            ? '¿Quién ha ganado?'
            : `¿Quién gana ${match.sheet === 'VERSUS' ? 'esta partida' : 'esta ronda'}?`}
      </p>
      <div className="board-winner-grid">
        {match.sides.map((side) => (
          <div key={side.id} className="board-winner-cell">
            <button
              type="button"
              className="glass-btn board-winner-btn"
              disabled={actions.busy || closed}
              onClick={(event) => {
                // Un doble toque apuntaría dos rondas.
                ignoreDoubleTap(event);
                void save(side.id);
              }}
            >
              <SideFaces side={side} size={36} />
              {label(side)}
            </button>
            <RoundCounters
              match={match}
              sideId={side.id}
              sideName={label(side)}
              counters={counters}
              disabled={closed}
            />
          </div>
        ))}
      </div>
      {notice && <KeptDraft text={notice} onClear={onDone ?? clear} />}
      {onDone && !closed && (
        <button type="button" className="glass-btn" onClick={onDone}>
          Cancelar
        </button>
      )}
    </section>
  );
}
