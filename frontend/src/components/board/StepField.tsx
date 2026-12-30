import { Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import Field from '../Field';
import { parseWhole } from './sheet/entryValues';

/** Un número de las reglas: se escribe o se sube y baja con − y +. */
export default function StepField({
  label,
  name,
  value,
  onChange,
  error,
  placeholder,
  min = 1,
}: {
  label: string;
  /** Cómo se dice en «Bajar…» y «Subir…». */
  name: string;
  value: string;
  onChange: (value: string) => void;
  error?: ReactNode;
  placeholder?: string;
  min?: number;
}) {
  const now = parseWhole(value);
  const step = (by: number) => {
    const next = (now || 0) + by;
    onChange(next < min ? '' : String(next));
  };
  return (
    <Field label={label} error={error}>
      {(control) => (
        <span className="board-step">
          <button
            type="button"
            aria-label={`Bajar ${name}`}
            disabled={!now}
            onClick={() => step(-1)}
          >
            <Minus size={18} aria-hidden="true" />
          </button>
          <input
            {...control}
            inputMode="numeric"
            value={value}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
          />
          <button type="button" aria-label={`Subir ${name}`} onClick={() => step(1)}>
            <Plus size={18} aria-hidden="true" />
          </button>
        </span>
      )}
    </Field>
  );
}
