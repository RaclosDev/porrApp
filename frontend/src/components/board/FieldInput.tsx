import type { BoardField } from '../../services/endpoints/board';
import Field from '../Field';

interface Props {
  field: BoardField;
  value: string;
  onChange: (value: string) => void;
  /** Texto del campo; por defecto, el nombre del dato. */
  label?: string;
  disabled?: boolean;
  placeholder?: string;
}

/** Un dato extra de partida o de jugador, con el control que pide su tipo. */
export default function FieldInput({
  field,
  value,
  onChange,
  label,
  disabled,
  placeholder,
}: Props) {
  const text = label ?? field.label;
  if (field.type === 'BOOL') {
    return (
      <label className="board-check">
        <input
          type="checkbox"
          checked={value === 'true'}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked ? 'true' : '')}
        />
        {text}
      </label>
    );
  }
  if (field.type === 'CHOICE' && field.options?.length) {
    const listId = `board-field-${field.key}`;
    return (
      <Field label={text}>
        {(control) => (
          <>
            <input
              {...control}
              className="glass-input"
              list={listId}
              placeholder={field.options?.slice(0, 2).join(', ')}
              value={value}
              maxLength={60}
              disabled={disabled}
              onChange={(event) => onChange(event.target.value)}
            />
            <datalist id={listId}>
              {field.options?.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </>
        )}
      </Field>
    );
  }
  return (
    <Field label={text}>
      <input
        className="glass-input"
        inputMode={field.type === 'NUMBER' ? 'decimal' : undefined}
        placeholder={field.type === 'NUMBER' ? undefined : placeholder}
        value={value}
        maxLength={60}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}
