import type { PokerExtra, PokerSettings } from '../../../services/endpoints/poker';
import Field from '../../Field';
import SelectMenu from '../../SelectMenu';
import { chips, cutoffText, noLeadingZero, playLevelNumber } from '../pokerFormat';
import NumberField from './NumberField';

/** Recompras o add-on: una tarjeta con interruptor; al activarla, sus cuatro datos en rejilla. */
export default function ExtraFields({
  label,
  extra,
  settings,
  multiple,
  onChange,
}: {
  label: string;
  extra: PokerExtra | null;
  settings: PokerSettings;
  multiple?: boolean;
  onChange: (extra: PokerExtra | null) => void;
}) {
  const name = multiple ? 'recompras' : 'add-on';
  const perPlayer = multiple ? 'Recompras por jugador' : 'Add-ons por jugador';
  const unlimited = extra?.limit === null;
  // Una casilla vacía se resume con una raya.
  const summary = extra
    ? `${(extra.costCents / 100).toLocaleString('es-ES')} € → ${chips(extra.chips)} fichas · hasta el ${cutoffText(settings.levels, extra.throughLevel)}`.replaceAll(
        'NaN',
        '–',
      )
    : multiple
      ? 'Quien se quede sin fichas puede volver a comprar.'
      : 'Una compra extra de fichas para todos; tú decides cuántas por jugador.';
  return (
    <section
      role="group"
      aria-label={label}
      className={extra ? 'poker-extra is-on' : 'poker-extra'}
    >
      <label className="poker-extra-head">
        <span>
          <span className="poker-extra-title">{label}</span>
          <span className="poker-note">{summary}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="poker-switch"
          aria-label={`Activar ${name}`}
          checked={Boolean(extra)}
          onChange={(event) =>
            onChange(
              event.target.checked
                ? {
                    costCents: settings.buyInCents,
                    chips: settings.startingChips,
                    limit: multiple ? null : 1,
                    throughLevel: Math.min(settings.levels.length, multiple ? 4 : 5),
                  }
                : null,
            )
          }
        />
      </label>
      {extra && (
        <div className="poker-fields poker-extra-fields">
          <NumberField
            label="Importe"
            unit="€"
            value={extra.costCents}
            cents
            onChange={(costCents) => onChange({ ...extra, costCents })}
          />
          <NumberField
            label="Fichas"
            min={1}
            value={extra.chips}
            onChange={(value) => onChange({ ...extra, chips: value })}
          />
          <div className="poker-limit-field">
            <Field label="Por jugador">
              <input
                type="number"
                className="glass-input"
                aria-label={perPlayer}
                inputMode="numeric"
                step="1"
                min={1}
                max={20}
                required={unlimited ? undefined : true}
                disabled={unlimited}
                placeholder={unlimited ? 'Sin límite' : undefined}
                value={unlimited || Number.isNaN(extra.limit) ? '' : (extra.limit ?? '')}
                onChange={(event) =>
                  onChange({ ...extra, limit: noLeadingZero(event.currentTarget) })
                }
              />
            </Field>
            <label className="poker-check">
              <input
                type="checkbox"
                aria-label={`${multiple ? 'Recompras' : 'Add-ons'} sin límite`}
                checked={unlimited}
                onChange={(event) => onChange({ ...extra, limit: event.target.checked ? null : 1 })}
              />
              Sin límite
            </label>
          </div>
          <Field label="Hasta el final de">
            <SelectMenu
              className="glass-input"
              label="Hasta el final de"
              value={String(extra.throughLevel)}
              onChange={(next) => onChange({ ...extra, throughLevel: Number(next) })}
              items={settings.levels.map((level, index) => ({
                value: String(index + 1),
                label:
                  level.big === 0
                    ? `Descanso tras el nivel ${playLevelNumber(settings.levels, index)}`
                    : `Nivel ${playLevelNumber(settings.levels, index)} · ${chips(level.small)} / ${chips(level.big)}`,
              }))}
            />
          </Field>
        </div>
      )}
    </section>
  );
}
