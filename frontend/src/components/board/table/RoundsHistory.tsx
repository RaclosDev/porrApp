import { Pencil } from 'lucide-react';
import type { BoardEntry, BoardValue } from '../../../services/endpoints/board';
import TableDialog from './TableDialog';
import type { TableProps } from './TableMode';

/** Las rondas apuntadas, y desde ahí corregir, borrar la última o dar la partida por terminada. */
export default function RoundsHistory({
  match,
  label,
  actions,
  onFinish,
  onFix,
  onClose,
  cell = (value) => value?.points ?? 0,
}: TableProps & {
  onFix?: (entry: BoardEntry) => void;
  cell?: (value?: BoardValue) => string | number;
}) {
  return (
    <TableDialog title="Rondas" onClose={onClose}>
      <div className="rounds-history">
        <table>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Ronda</span>
              </th>
              {match.sides.map((side) => (
                <th key={side.id} scope="col">
                  {label(side)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {match.entries.map((entry) => (
              <tr key={entry.id}>
                <th scope="row">
                  {onFix ? (
                    <button
                      type="button"
                      aria-label={`Corregir la ronda ${entry.number}`}
                      onClick={() => onFix(entry)}
                    >
                      <Pencil size={16} aria-hidden="true" /> {entry.number}
                    </button>
                  ) : (
                    entry.number
                  )}
                </th>
                {match.sides.map((side) => (
                  <td key={side.id}>
                    {cell(entry.values.find((value) => value.sideId === side.id))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-choices">
        <button
          type="button"
          className="table-btn"
          disabled={actions.busy}
          onClick={() => {
            onClose();
            void actions.remove(match.entries[match.entries.length - 1].id);
          }}
        >
          Borrar la última
        </button>
        {!match.state.finished && (
          <button type="button" className="table-btn" disabled={actions.busy} onClick={onFinish}>
            Terminar partida
          </button>
        )}
        <button type="button" className="table-btn is-main" onClick={onClose}>
          Listo
        </button>
      </div>
    </TableDialog>
  );
}
