import { useState } from 'react';
import type { BoardField } from '../../../services/endpoints/board';
import FieldInput from '../FieldInput';
import type { SheetPartProps } from './sheetTypes';

type Props = Omit<SheetPartProps, 'actions'> & Partial<Pick<SheetPartProps, 'actions'>>;

type Values = Record<string, string>;
interface Edits {
  fields: Values;
  sides: Record<number, Values>;
}
const NO_EDITS: Edits = { fields: {}, sides: {} };

/** Lo que queda por guardar: lo escrito menos lo que ya se ha enviado tal cual. */
const without = (now: Values, sent: Values = {}): Values =>
  Object.fromEntries(Object.entries(now).filter(([key, value]) => sent[key] !== value));

/** Los datos extra de la partida y de cada lado, si el juego los pide. */
export default function FieldsPanel({ match, label, actions }: Props) {
  const fields = match.rules.fields ?? [];
  const matchFields = fields.filter((field) => field.scope === 'MATCH');
  const playerFields = fields.filter((field) => field.scope === 'PLAYER');
  // Aquí solo lo que se ha tocado: lo demás sale siempre de la partida, que otro puede estar cambiando.
  const [edits, setEdits] = useState(NO_EDITS);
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

  const save = async (sent: Edits) => {
    if (!(await actions?.saveFields())) return;
    // Tras pintarse la partida recién guardada: si no, se vería un instante el valor de antes.
    window.setTimeout(() =>
      setEdits((now) => ({
        fields: without(now.fields, sent.fields),
        sides: Object.fromEntries(
          Object.entries(now.sides).map(([id, own]) => [id, without(own, sent.sides[Number(id)])]),
        ),
      })),
    );
  };
  const update = (field: BoardField, next: Edits) => {
    setEdits(next);
    actions?.draftFields(next.fields, next.sides);
    // Una casilla no recibe el foco en iPhone: no habrá salida del campo que la guarde.
    if (field.type === 'BOOL') void save(next);
  };

  return (
    // Se guarda al salir de cada campo; terminar la partida también envía lo que quede.
    <details className="board-fields" open={open} onBlur={() => void save(edits)}>
      <summary>Datos extra</summary>
      {matchFields.length > 0 && (
        <div className="board-grid-2">
          {matchFields.map((field) => (
            <FieldInput
              key={field.key}
              field={field}
              value={edits.fields[field.key] ?? match.fields?.[field.key] ?? ''}
              disabled={!canEdit}
              onChange={(value) =>
                update(field, { ...edits, fields: { ...edits.fields, [field.key]: value } })
              }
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
                  value={edits.sides[side.id]?.[field.key] ?? side.fields[field.key] ?? ''}
                  disabled={!canEdit}
                  onChange={(value) =>
                    update(field, {
                      ...edits,
                      sides: {
                        ...edits.sides,
                        [side.id]: { ...edits.sides[side.id], [field.key]: value },
                      },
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
