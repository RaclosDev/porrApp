import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import SideFaces from './SideFaces';
import { sendEntry } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** Orden de caída: un toque en quien cae; los que siguen suman uno. */
export default function FallInput(props: EntryInputProps) {
  const { match, label, actions } = props;
  const alive = match.sides.filter(
    (side) => !match.state.sides.find((s) => s.sideId === side.id)?.eliminated,
  );
  // Se deshace desde la lista de caídas: un aviso flotante taparía a quien cae después.
  const fall = (fallen: number) =>
    void sendEntry(
      props,
      match.sides.map((side) => ({
        sideId: side.id,
        points: alive.includes(side) && side.id !== fallen ? 1 : 0,
        won: false,
        extras: null,
      })),
    );
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="field-label">¿Quién cae?</p>
      <div className="board-winner-grid">
        {alive.map((side) => (
          <button
            key={side.id}
            type="button"
            className="glass-btn board-winner-btn"
            disabled={actions.busy}
            onClick={(event) => {
              // El segundo toque caería en quien ocupa el hueco.
              ignoreDoubleTap(event);
              fall(side.id);
            }}
          >
            <SideFaces side={side} size={36} />
            {label(side)}
          </button>
        ))}
      </div>
      <p className="poker-note">Gana el último que quede en pie.</p>
    </section>
  );
}
