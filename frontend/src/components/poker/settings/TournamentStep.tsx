import type { ReactNode } from 'react';
import type { PokerPlace, PokerSession, PokerSettings } from '../../../services/endpoints/poker';
import Field from '../../Field';
import SelectMenu from '../../SelectMenu';
import PokerDatePicker from '../PokerDatePicker';
import { MONEY_NOTE } from '../pokerFormat';
import NumberField from './NumberField';
import { isPlaceChosen, quickDates, templateLabel, type Schedule } from './settingsDraft';

interface Props {
  draft: PokerSettings;
  onPatch: (changes: Partial<PokerSettings>) => void;
  schedule: Schedule;
  onSchedule: (changes: Partial<Schedule>) => void;
  /** Sitios donde ya se ha jugado, para elegirlos de un toque. */
  places: PokerPlace[];
  /** Torneos cerrados de los que copiar el formato. */
  templates: PokerSession[];
  templateId?: PokerSession['id'];
  onCopyFormat: (source: PokerSession) => void;
  /** En juego no se cambia la fecha. */
  playing: boolean;
  /** Los jugadores de la mesa, con el torneo en juego. */
  live?: ReactNode;
}

/** Primer paso: cuándo, dónde y con cuánto se juega. */
export default function TournamentStep({
  draft,
  onPatch,
  schedule,
  onSchedule,
  places,
  templates,
  templateId,
  onCopyFormat,
  playing,
  live,
}: Props) {
  return (
    <div className="poker-fields poker-basics">
      {live}
      {templates.length > 1 && (
        <Field label="Copiar formato de…" className="poker-template">
          <SelectMenu
            className="glass-input"
            label="Copiar formato de"
            value={String(templateId ?? '')}
            onChange={(next) => {
              const source = templates.find((session) => String(session.id) === next);
              if (source) onCopyFormat(source);
            }}
            items={templates.map((session) => ({
              value: String(session.id),
              label: templateLabel(session),
            }))}
          />
        </Field>
      )}
      {!playing && (
        <PokerDatePicker
          label="Fecha"
          value={schedule.day}
          onChange={(day) => onSchedule({ day })}
        />
      )}
      <div className="poker-date-picks" role="group" aria-label="Fechas rápidas" hidden={playing}>
        {quickDates().map((pick) => (
          <button
            key={pick.value}
            type="button"
            className={schedule.day === pick.value ? 'is-active' : undefined}
            aria-pressed={schedule.day === pick.value}
            onClick={() => onSchedule({ day: pick.value })}
          >
            {pick.label}
          </button>
        ))}
      </div>
      {!playing && (
        <Field label="Hora" optional className="poker-place-field">
          <input
            type="time"
            className="glass-input poker-time-input"
            step={300}
            value={schedule.hour}
            onChange={(event) => onSchedule({ hour: event.currentTarget.value })}
          />
        </Field>
      )}
      <Field label="Lugar" optional className="poker-place-field">
        <input
          type="text"
          className="glass-input"
          maxLength={60}
          placeholder="Casa de Dani"
          value={schedule.placeName}
          onChange={(event) => onSchedule({ placeName: event.currentTarget.value })}
        />
      </Field>
      {places.length > 0 && (
        <div className="poker-date-picks" role="group" aria-label="Lugares de otros torneos">
          {places.map((saved) => {
            const active = isPlaceChosen(schedule, saved);
            return (
              <button
                key={saved.name}
                type="button"
                className={active ? 'is-active' : undefined}
                aria-pressed={active}
                onClick={() =>
                  onSchedule({
                    placeName: active ? '' : saved.name,
                    placeAddress: active ? '' : (saved.address ?? ''),
                  })
                }
              >
                {saved.name}
              </button>
            );
          })}
        </div>
      )}
      <Field label="Dirección" optional className="poker-place-field">
        <input
          type="text"
          className="glass-input"
          maxLength={200}
          autoComplete="off"
          placeholder="Calle, número y ciudad"
          value={schedule.placeAddress}
          onChange={(event) => onSchedule({ placeAddress: event.currentTarget.value })}
        />
      </Field>
      <NumberField
        label="Entrada"
        unit="€"
        cents
        value={draft.buyInCents}
        onChange={(buyInCents) => onPatch({ buyInCents })}
      />
      <NumberField
        label="Fichas iniciales"
        min={1}
        value={draft.startingChips}
        onChange={(startingChips) => onPatch({ startingChips })}
      />
      <p className="poker-note poker-money-note">{MONEY_NOTE}</p>
    </div>
  );
}
