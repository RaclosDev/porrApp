import { SEASON_PHASE_COPY, seasonPhaseUnavailableReason } from './draft/seasonPhases';
import { errorId, FIELD_IDS } from './draft/validation';
import { FieldError } from './parts';
import type { StepProps } from './useLeagueDraft';
import type { SeasonPhase } from '../../types/api';

const PHASES: SeasonPhase[] = ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'];

/**
 * Temporada completa: qué fases juega la liga. Las que ya no se pueden jugar (la clasificación con la fase
 * de liga empezada) se ven desactivadas con el motivo; hace falta al menos una.
 */
export default function SeasonPhasesField({ draft, update, errors, ctx }: StepProps) {
  const fieldId = FIELD_IDS.seasonPhases;
  const toggle = (phase: SeasonPhase, on: boolean) =>
    update({
      seasonPhases: PHASES.filter((item) =>
        item === phase ? on : draft.seasonPhases.includes(item),
      ),
    });
  return (
    <fieldset
      id={fieldId}
      className="create-league-fieldset create-league-segments"
      aria-describedby={errors.seasonPhases ? errorId(fieldId) : undefined}
    >
      <legend className="create-league-section-title">Fases que se juegan</legend>
      {PHASES.map((phase) => {
        const reason = seasonPhaseUnavailableReason(phase, draft, ctx);
        return (
          <label key={phase} className="create-league-check">
            <input
              type="checkbox"
              checked={!reason && draft.seasonPhases.includes(phase)}
              disabled={Boolean(reason)}
              onChange={(event) => toggle(phase, event.target.checked)}
            />
            <span>
              {SEASON_PHASE_COPY[phase].title}{' '}
              <span className="create-league-hint">{reason ?? SEASON_PHASE_COPY[phase].text}</span>
            </span>
          </label>
        );
      })}
      <FieldError fieldId={fieldId} message={errors.seasonPhases} />
    </fieldset>
  );
}
