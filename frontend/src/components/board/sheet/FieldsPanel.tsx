import { useState } from 'react';
import type { BoardField, BoardSide } from '../../../services/endpoints/board';
import FieldInput from '../FieldInput';
import KeptDraft from './KeptDraft';
import { keptForm, useDraft } from './draft';
import type { EntryInputProps, SheetPartProps } from './sheetTypes';

type Props = Omit<SheetPartProps, 'actions'> &
  Partial<Pick<SheetPartProps, 'actions'>> &
  Pick<EntryInputProps, 'onDraft'>;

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
export default function FieldsPanel({ match, label, actions, onDraft }: Props) {
  const fields = match.rules.fields ?? [];
  const matchFields = fields.filter((field) => field.scope === 'MATCH');
  const playerFields = fields.filter((field) => field.scope === 'PLAYER');
  // Aquí solo lo que se ha tocado: lo demás sale siempre de la partida, que otro puede estar cambiando.
  const [before] = useState(() => keptForm(actions?.kept, 'fields')?.value as Edits | undefined);
  const [edits, setEdits] = useState(before ?? NO_EDITS);
  // Un solo dato por jugador (su equipo, su mazo): da nombre al bloque y cada uno va en una línea.
  const single = matchFields.length === 0 && playerFields.length === 1 && match.sheet !== 'COOP';
  const canEdit = !!actions && match.canEdit;
  const filled =
    Object.values(match.fields ?? {}).some(Boolean) ||
    match.sides.some((side) => Object.values(side.fields).some(Boolean));
  // Cerrados salvo que quede algo a medias: apuntar manda.
  const [open] = useState(!!before);
  // Lo escrito que la partida todavía no tiene (vaciar un dato también cuenta).
  const unsaved = [
    ...Object.entries(edits.fields).filter(([key, value]) => value !== (match.fields?.[key] ?? '')),
    ...match.sides.flatMap((side) =>
      Object.entries(edits.sides[side.id] ?? {}).filter(
        ([key, value]) => value !== (side.fields[key] ?? ''),
      ),
    ),
  ].map(([key, value]) => `${key}=${value}`);
  const draft = useDraft({
    kept: actions?.kept,
    form: 'fields',
    content: unsaved,
    value: edits,
    same: unsaved.length === 0,
    closed: !canEdit,
    busy: !!actions?.busy,
    closedText: 'La partida ya ha acabado: esto no está guardado.',
    onDraft,
  });
  if (matchFields.length === 0 && playerFields.length === 0) return null;
  if (!canEdit && !filled && !draft.written) return null;

  const save = async (sent: Edits) => {
    if (!canEdit) return;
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

  const playerInput = (field: BoardField, side: BoardSide, name: string, key = field.key) => (
    <FieldInput
      key={`${key}-${side.id}`}
      field={{ ...field, key: `${key}-${side.id}` }}
      label={name}
      value={edits.sides[side.id]?.[key] ?? side.fields[key] ?? ''}
      disabled={!canEdit}
      onChange={(value) =>
        update(field, {
          ...edits,
          sides: {
            ...edits.sides,
            [side.id]: { ...edits.sides[side.id], [key]: value },
          },
        })
      }
    />
  );

  return (
    // Se guarda al salir de cada campo; terminar la partida también envía lo que quede.
    <details className="board-fields" open={open} onBlur={() => void save(edits)}>
      <summary>{single ? playerFields[0].label : 'Datos extra'}</summary>
      {draft.notice && (
        <KeptDraft
          text={draft.notice}
          onClear={() => {
            setEdits(NO_EDITS);
            actions?.draftFields({}, {});
          }}
        />
      )}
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
      {single && (
        <div className="board-grid-2 board-fields-single">
          {match.sides.map((side) => playerInput(playerFields[0], side, label(side)))}
        </div>
      )}
      {!single &&
        playerFields.length > 0 &&
        match.sides.map((side) => (
          <fieldset key={side.id} className="board-fieldset">
            {/* En un cooperativo solo hay un grupo: su nombre no aclara nada. */}
            <legend className={match.sheet === 'COOP' ? 'sr-only' : 'field-label'}>
              {label(side)}
            </legend>
            <div className="board-grid-2">
              {match.sheet !== 'COOP'
                ? playerFields.map((field) => playerInput(field, side, field.label))
                : playerFields.flatMap((field) => [
                    // Lo apuntado antes para todo el grupo a la vez se sigue viendo.
                    ...(side.fields[field.key] ? [playerInput(field, side, field.label)] : []),
                    ...side.playerIds.map((id, seat) =>
                      playerInput(
                        field,
                        side,
                        `${field.label} de ${side.playerNames[seat]}`,
                        `${field.key}#${id}`,
                      ),
                    ),
                  ])}
            </div>
          </fieldset>
        ))}
    </details>
  );
}
