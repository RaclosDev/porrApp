import Field from '../../Field';
import DecimalInput from './DecimalInput';
import { noLeadingZero } from '../pokerFormat';

export default function NumberField({
  label,
  unit,
  value,
  onChange,
  min = 0,
  max = 10_000_000,
  cents = false,
}: {
  label: string;
  /** Unidad que se ve dentro de la casilla; el nombre accesible la lleva entre paréntesis. */
  unit?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  cents?: boolean;
}) {
  const name = unit ? `${label} (${unit})` : undefined;
  return (
    <Field label={label}>
      {(control) => (
        <span className={unit ? 'poker-input-unit' : undefined} data-unit={unit}>
          {cents ? (
            <DecimalInput
              {...control}
              className="glass-input"
              required
              aria-label={name}
              min={min}
              max={10_000}
              value={value / 100}
              onChange={(euros) => onChange(Math.round(euros * 100))}
            />
          ) : (
            <input
              {...control}
              type="number"
              className="glass-input"
              required
              aria-label={name}
              inputMode="numeric"
              step="1"
              min={min}
              max={max}
              value={Number.isNaN(value) ? '' : value}
              onChange={(event) => onChange(Math.round(noLeadingZero(event.currentTarget)))}
            />
          )}
        </span>
      )}
    </Field>
  );
}
