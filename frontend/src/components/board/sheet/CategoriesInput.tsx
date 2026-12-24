import { useEffect, useState } from 'react';
import type { BoardSide } from '../../../services/endpoints/board';
import { correctionTitle } from '../boardFormat';
import EntryButtons from './EntryButtons';
import KeptDraft from './KeptDraft';
import SideFaces from './SideFaces';
import WrongCell from './WrongCell';
import { confirmMissing, roundFieldsOf, savedValue, sendEntry, useCells } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** El tope de cada apartado en el servidor. */
const MAX_CELL = 1000;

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
  const outOfRange = match.sides
    .flatMap((side) => roundFields.map((field) => ({ side, field })))
    .find(({ side, field }) => Math.abs(cells.value(side.id, field.key) ?? 0) > MAX_CELL);
  const clear = () => {
    cells.reset();
    onDraft?.(false);
  };
  // El resultado que ya hay en la partida: si es lo mismo que lo escrito (la respuesta propia se perdió), no falta nada.
  const saved = match.entries[0];
  const same =
    !!saved &&
    match.sides.every((side) =>
      roundFields.every(
        (field) =>
          (cells.value(side.id, field.key) ?? 0) ===
          (savedValue(saved, side.id)?.extras?.[field.key] ?? 0),
      ),
    );
  const alreadySaved = !!closed && same;
  useEffect(() => {
    if (alreadySaved) onDraft?.(false);
  }, [alreadySaved, onDraft]);
  // Otro guardó mientras se escribía y se ha reabierto: lo que se ve no es lo guardado.
  const [startedWith] = useState(editing?.id);
  const theirs = !closed && !!editing && editing.id !== startedWith && !same;
  if (alreadySaved) return null;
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
      {outOfRange && (
        <p className="poker-note board-unbalanced" role="alert">
          {outOfRange.field.label} de {label(outOfRange.side)}: entre -{MAX_CELL} y {MAX_CELL}
        </p>
      )}
      {theirs && (
        <KeptDraft text="Hay otro resultado guardado: esto es lo que escribiste." onClear={clear} />
      )}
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
          disabled={
            actions.busy || blank.length === match.sides.length || !!cells.wrong || !!outOfRange
          }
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
