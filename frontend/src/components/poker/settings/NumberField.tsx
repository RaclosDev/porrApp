import Field from '../../Field';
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
  const factor = cents ? 100 : 1;
  return (
    <Field label={label}>
      {(control) => (
        <span className={unit ? 'poker-input-unit' : undefined} data-unit={unit}>
          <input
            {...control}
            type="number"
            className="glass-input"
            required
            aria-label={unit ? `${label} (${unit})` : undefined}
            inputMode={cents ? 'decimal' : 'numeric'}
            step={cents ? '0.01' : '1'}
            min={min}
            max={cents ? 10_000 : max}
            value={Number.isNaN(value) ? '' : value / factor}
            onChange={(event) => onChange(Math.round(noLeadingZero(event.currentTarget) * factor))}
          />
        </span>
      )}
    </Field>
  );
}
