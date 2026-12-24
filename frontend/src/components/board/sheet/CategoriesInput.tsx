import type { BoardSide } from '../../../services/endpoints/board';
import { correctionTitle } from '../boardFormat';
import EntryButtons from './EntryButtons';
import KeptDraft from './KeptDraft';
import SideFaces from './SideFaces';
import WrongCell from './WrongCell';
import { confirmMissing, roundFieldsOf, sendEntry, useCells } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** Por categorías: los puntos de cada apartado; la suma es el resultado. */
export default function CategoriesInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone, onDraft, closed } = props;
  const cells = useCells(match, editing);
  const roundFields = roundFieldsOf(match);
  const sum = (side: BoardSide) =>
    roundFields.reduce((total, field) => total + (cells.value(side.id, field.key) || 0), 0);
  const blank = match.sides.filter((side) =>
    roundFields.every((field) => cells.value(side.id, field.key) === null),
  );
  const clear = () => {
    cells.reset();
    onDraft?.(false);
  };
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="field-label">
        {editing && !closed ? correctionTitle(match, editing) : 'Puntos de cada apartado'}
      </p>
      <div className="tracker-table-wrap">
        <table className="tracker-table board-category-table">
          <thead>
            <tr>
              <th scope="col">Apartado</th>
              {match.sides.map((side) => (
                <th key={side.id} scope="col" className="is-num">
                  <SideFaces side={side} size={28} />
                  <span>{label(side)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roundFields.map((field) => (
              <tr key={field.key}>
                <th scope="row">{field.label}</th>
                {match.sides.map((side) => (
                  <td key={side.id} className="is-num">
                    <input
                      className="glass-input board-small-input"
                      inputMode="numeric"
                      aria-label={`${field.label} de ${label(side)}`}
                      value={cells.text(side.id, field.key)}
                      placeholder="0"
                      readOnly={closed}
                      onChange={(event) => {
                        cells.set(side.id, field.key, event.target.value);
                        onDraft?.(true);
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              {match.sides.map((side) => (
                <td key={side.id} className="is-num board-category-total">
                  {sum(side)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <WrongCell text={cells.wrong} />
      {closed ? (
        !actions.busy && (
          <KeptDraft
            text="Otro ya ha guardado el resultado: esto no está guardado."
            onClear={clear}
          />
        )
      ) : (
        <EntryButtons
          saveLabel="Guardar resultado"
          editing={!!editing}
          disabled={actions.busy || blank.length === match.sides.length || !!cells.wrong}
          onSave={async () => {
            if (!(await confirmMissing(blank.map(label)))) return;
            await sendEntry(
              props,
              match.sides.map((side) => ({
                sideId: side.id,
                points: sum(side),
                won: false,
                extras: Object.fromEntries(
                  roundFields.map((field) => [field.key, cells.value(side.id, field.key) ?? 0]),
                ),
              })),
              clear,
            );
          }}
          onCancel={onDone}
        />
      )}
    </section>
  );
}
