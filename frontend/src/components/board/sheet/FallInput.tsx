import { undoToast } from '../../../utils/undoToast';
import SideFaces from './SideFaces';
import { sendEntry } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** Orden de caída: un toque en quien cae; los que siguen suman uno. */
export default function FallInput(props: EntryInputProps) {
  const { match, label, actions } = props;
  const alive = match.sides.filter(
    (side) => !match.state.sides.find((s) => s.sideId === side.id)?.eliminated,
  );
  const fall = async (fallen: number) => {
    const entryNumber = match.entries.length + 1;
    const saved = await sendEntry(
      props,
      match.sides.map((side) => ({
        sideId: side.id,
        points: alive.includes(side) && side.id !== fallen ? 1 : 0,
        won: false,
        extras: null,
      })),
    );
    const fallenSide = match.sides.find((side) => side.id === fallen);
    // La caída se apunta al momento; el aviso la deshace si siguiera siendo la última (T13).
    if (saved && fallenSide && actions.removeLast) {
      const removeLast = actions.removeLast;
      undoToast(`Cae ${label(fallenSide)}`, async () => {
        await removeLast(entryNumber);
      });
    }
  };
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
            onClick={() => void fall(side.id)}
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
