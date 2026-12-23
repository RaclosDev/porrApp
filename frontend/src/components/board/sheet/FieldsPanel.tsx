import { useState } from 'react';
import type { BoardField } from '../../../services/endpoints/board';
import FieldInput from '../FieldInput';
import type { SheetPartProps } from './sheetTypes';

type Props = Omit<SheetPartProps, 'actions'> & Partial<Pick<SheetPartProps, 'actions'>>;

/** Los datos extra de la partida y de cada lado, si el juego los pide. */
export default function FieldsPanel({ match, label, actions }: Props) {
  const fields = match.rules.fields ?? [];
  const matchFields = fields.filter((field) => field.scope === 'MATCH');
  const playerFields = fields.filter((field) => field.scope === 'PLAYER');
  const [values, setValues] = useState<Record<string, string>>(match.fields ?? {});
  const [sideValues, setSideValues] = useState<Record<number, Record<string, string>>>(() =>
    Object.fromEntries(match.sides.map((side) => [side.id, { ...side.fields }])),
  );
  const canEdit = !!actions && match.canEdit;
  const filled =
    Object.values(match.fields ?? {}).some(Boolean) ||
    match.sides.some((side) => Object.values(side.fields).some(Boolean));
  // Con muchos campos empieza cerrado: apuntar y terminar la partida tienen que quedar a mano.
  const inputs = matchFields.length + playerFields.length * match.sides.length;
  // Solo decide cómo se abre: al guardar el primer dato no debe cerrarse en las manos.
  const [open] = useState(canEdit && !filled && match.status === 'PLAYING' && inputs <= 2);
  if (matchFields.length === 0 && playerFields.length === 0) return null;
  if (!canEdit && !filled) return null;

  const update = (
    field: BoardField,
    nextValues: Record<string, string>,
    nextSides: Record<number, Record<string, string>>,
  ) => {
    setValues(nextValues);
    setSideValues(nextSides);
    actions?.draftFields(nextValues, nextSides);
    // Una casilla no recibe el foco en iPhone: no habrá salida del campo que la guarde.
    if (field.type === 'BOOL') actions?.saveFields();
  };

  return (
    // Se guarda al salir de cada campo; terminar la partida también envía lo que quede.
    <details className="board-fields" open={open} onBlur={() => actions?.saveFields()}>
      <summary>Datos extra</summary>
      {matchFields.length > 0 && (
        <div className="board-grid-2">
          {matchFields.map((field) => (
            <FieldInput
              key={field.key}
              field={field}
              value={values[field.key] ?? ''}
              disabled={!canEdit}
              onChange={(value) => update(field, { ...values, [field.key]: value }, sideValues)}
            />
          ))}
        </div>
      )}
      {playerFields.length > 0 &&
        match.sides.map((side) => (
          <fieldset key={side.id} className="board-fieldset">
            <legend className="field-label">{label(side)}</legend>
            <div className="board-grid-2">
              {playerFields.map((field) => (
                <FieldInput
                  key={field.key}
                  field={{ ...field, key: `${field.key}-${side.id}` }}
                  label={field.label}
                  value={sideValues[side.id]?.[field.key] ?? ''}
                  disabled={!canEdit}
                  onChange={(value) =>
                    update(field, values, {
                      ...sideValues,
                      [side.id]: { ...sideValues[side.id], [field.key]: value },
                    })
                  }
                />
              ))}
            </div>
          </fieldset>
        ))}
    </details>
  );
}
