import { Check } from 'lucide-react';
import { SPORT_LABELS, sportChoices } from './draft/competitions';
import { errorId, FIELD_IDS } from './draft/validation';
import { FieldError, onRadioTap } from './parts';
import { SportArt } from './SportArt';
import type { StepProps } from './useLeagueDraft';

/**
 * Paso 1: el deporte, en filas con su ilustración. Filtra las competiciones del paso siguiente.
 * Cada ficha lleva su radio nativo (oculto a la vista) para el teclado y el lector.
 */
export default function SportStep({ draft, update, pick, errors, ctx }: StepProps) {
  return (
    <fieldset
      id={FIELD_IDS.sport}
      className="create-league-fieldset"
      aria-describedby={errors.sport ? errorId(FIELD_IDS.sport) : undefined}
    >
      <legend className="sr-only">Deporte</legend>
      <div className="create-league-sports">
        {sportChoices(ctx).map((sport) => {
          const id = `cl-sport-${sport}`;
          const checked = draft.sport === sport;
          // Al dejar «otro deporte» se vuelve a poder elegir una competición oficial.
          const choice = draft.sport === 'OTHER' ? { sport, custom: false } : { sport };
          return (
            <label
              key={sport}
              htmlFor={id}
              className={`create-league-sport${checked ? ' is-checked' : ''}`}
            >
              <input
                type="radio"
                id={id}
                name="cl-sport"
                value={sport}
                checked={checked}
                aria-labelledby={`${id}-name`}
                aria-describedby={sport === 'OTHER' ? `${id}-text` : undefined}
                onChange={() => update(choice)}
                onClick={onRadioTap(pick && (() => pick(choice)))}
              />
              <SportArt sport={sport} size={30} />
              <span className="create-league-sport-body">
                <span id={`${id}-name`} className="create-league-sport-name">
                  {SPORT_LABELS[sport]}
                </span>
                {/* Otro deporte: la competición la montas tú. */}
                {sport === 'OTHER' && (
                  <span id={`${id}-text`} className="create-league-sport-text">
                    Tú pones los partidos
                  </span>
                )}
              </span>
              <span className="create-league-check-badge" aria-hidden="true">
                <Check size={14} strokeWidth={3} />
              </span>
            </label>
          );
        })}
      </div>
      <FieldError fieldId={FIELD_IDS.sport} message={errors.sport} />
    </fieldset>
  );
}
