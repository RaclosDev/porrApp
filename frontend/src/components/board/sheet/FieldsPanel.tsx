import { useState } from 'react';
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
  if (matchFields.length === 0 && playerFields.length === 0) return null;
  const filled =
    Object.values(match.fields ?? {}).some(Boolean) ||
    match.sides.some((side) => Object.values(side.fields).some(Boolean));
  if (!canEdit && !filled) return null;

  return (
    <details className="board-fields" open={canEdit && !filled && match.status === 'PLAYING'}>
      <summary>Datos extra</summary>
      {matchFields.length > 0 && (
        <div className="board-grid-2">
          {matchFields.map((field) => (
            <FieldInput
              key={field.key}
              field={field}
              value={values[field.key] ?? ''}
              disabled={!canEdit}
              onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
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
                    setSideValues((current) => ({
                      ...current,
                      [side.id]: { ...(current[side.id] ?? {}), [field.key]: value },
                    }))
                  }
                />
              ))}
            </div>
          </fieldset>
        ))}
      {canEdit && (
        <button
          type="button"
          className="glass-btn create-league-small-btn"
          disabled={actions.busy}
          onClick={() => actions.saveFields(values, sideValues)}
        >
          Guardar datos
        </button>
      )}
    </details>
  );
}
