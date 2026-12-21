import { correctionTitle } from '../boardFormat';
import RoundCounters from './RoundCounters';
import SideFaces from './SideFaces';
import { sendEntry, useCounters } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** Un toque en quien gana: ganador, rondas ganadas y enfrentamientos al mejor de N. */
export default function WinnerInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone } = props;
  const counters = useCounters(match, editing);
  const save = (winner: number) =>
    void sendEntry(
      props,
      match.sides.map((side) => ({
        sideId: side.id,
        won: side.id === winner,
        extras: counters.of(side.id),
      })),
      counters.reset,
    );
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="field-label">
        {editing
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
              disabled={actions.busy}
              onClick={() => save(side.id)}
            >
              <SideFaces side={side} size={36} />
              {label(side)}
            </button>
            <RoundCounters
              match={match}
              sideId={side.id}
              sideName={label(side)}
              counters={counters}
            />
          </div>
        ))}
      </div>
      {onDone && (
        <button type="button" className="glass-btn" onClick={onDone}>
          Cancelar
        </button>
      )}
    </section>
  );
}
