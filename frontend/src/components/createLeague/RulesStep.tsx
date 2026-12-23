import { RotateCcw } from 'lucide-react';
import ScoringRulesPanel from '../league/ScoringRulesPanel';
import type { LeagueScoring, TournamentRounds } from '../../types/api';
import { SCORING_MAX_POINTS, defaultScoringRules, toDraft } from '../../utils/scoringRules';
import { LOCK_UNIT_ITEMS, seasonLockText, type LockUnit } from '../groups/custom/lockModes';
import Field from '../Field';
import SelectMenu from '../SelectMenu';
import { undoToast } from '../../utils/undoToast';
import {
  isFightNights,
  isKnockoutDraw,
  isNbaDraft,
  pichichiApplies,
  rulesSport,
  scoringEditable,
  selectedCompetition,
} from './draft/leagueDraft';
import { lockModesFor } from './draft/lock';
import { errorId, FIELD_IDS } from './draft/validation';
import { toMadridLocal } from '../../utils/madridTime';
import { FieldError, OptionCard, StepSection } from './parts';
import type { StepProps } from './useLeagueDraft';

/** `YYYY-MM-DDTHH:mm` de ahora en hora de Madrid (la del cierre), para el mínimo del selector de fecha. */
const nowLocal = () => toMadridLocal();

function LockSection({ draft, update, errors, ctx }: StepProps) {
  const modes = lockModesFor(draft, ctx);
  if (draft.poolFormat === 'GRAND_PRIX') {
    return (
      <p className="create-league-hint">Cada Gran Premio se cierra al empezar la clasificación.</p>
    );
  }
  if (draft.poolFormat === 'SEASON' && modes.length === 0) {
    return (
      <p className="create-league-hint">{seasonLockText(draft.seasonPhases, draft.lockMode)}</p>
    );
  }
  if (modes.length === 0) return null;
  return (
    <>
      <fieldset className="create-league-fieldset">
        <legend className="sr-only">Cuándo se cierran las predicciones</legend>
        <div className="create-league-options">
          {modes.map((item) => (
            <OptionCard
              key={item.value}
              name="cl-lock-mode"
              value={item.value}
              checked={draft.lockMode === item.value}
              onChange={() => update({ lockMode: item.value })}
              title={item.label}
              description={item.hint}
            />
          ))}
        </div>
      </fieldset>
      {draft.lockMode === 'FIXED_DATE' ? (
        <Field id={FIELD_IDS.lockDate} label="Fecha y hora de cierre" error={errors.lockDate}>
          {(control) => (
            <input
              {...control}
              className="glass-input"
              type="datetime-local"
              min={nowLocal()}
              value={draft.lockDate}
              onChange={(event) => update({ lockDate: event.target.value })}
            />
          )}
        </Field>
      ) : (
        <Field
          id={FIELD_IDS.lockAmount}
          label={
            isFightNights(draft, ctx)
              ? draft.lockMode === 'PER_MATCH'
                ? 'Margen antes de cada bloque'
                : 'Margen antes de la velada'
              : draft.lockMode === 'PER_MATCH'
                ? 'Margen antes del partido'
                : 'Margen antes del primer partido'
          }
          hint="0 = justo al empezar. Máximo 30 días."
          error={errors.lockAmount}
        >
          {(control) => (
            <div className="create-league-inline">
              <input
                {...control}
                className="glass-input create-league-amount"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={draft.lockAmount}
                onChange={(event) => update({ lockAmount: event.target.value })}
              />
              <SelectMenu
                className="glass-input"
                label="Unidad del margen"
                value={draft.lockUnit}
                onChange={(unit) => update({ lockUnit: unit as LockUnit })}
                items={LOCK_UNIT_ITEMS}
              />
            </div>
          )}
        </Field>
      )}
    </>
  );
}

const OWN_BRACKET_ROUNDS: TournamentRounds = { firstRound: 'r32', thirdPlaceMatch: false };

function ScoringSection({ draft, update, errors, ctx }: StepProps) {
  if (!scoringEditable(draft)) return null;
  const defaults = defaultScoringRules(draft.sport);
  const scoring: LeagueScoring = {
    poolFormat: draft.poolFormat,
    pichichi: draft.pichichi,
    knockoutDraw: isKnockoutDraw(draft, ctx) && draft.poolFormat === 'KNOCKOUTS_ONLY',
    seasonPhases: draft.poolFormat === 'SEASON' ? draft.seasonPhases : undefined,
    fights: isFightNights(draft, ctx),
    nbaSeries: isNbaDraft(draft, ctx) && draft.poolFormat === 'KNOCKOUTS_ONLY',
    // En una competición propia, las reglas genéricas: no las de las series del LoL o la NFL.
    sport: rulesSport(draft),
    // Un cuadro propio no juega el tercer puesto, y al crearlo aún no se sabe cuántas rondas tendrá.
    tournamentRounds: selectedCompetition(draft, ctx)?.tournamentRounds ?? OWN_BRACKET_ROUNDS,
    editable: draft.customScoring,
    maxPoints: SCORING_MAX_POINTS,
    rules: defaults,
    defaults,
  };
  return (
    <div
      id={FIELD_IDS.scoring}
      aria-describedby={errors.scoring ? errorId(FIELD_IDS.scoring) : undefined}
    >
      {pichichiApplies(draft, ctx) && (
        <label className="create-league-check">
          <input
            type="checkbox"
            checked={draft.pichichi}
            onChange={(event) => update({ pichichi: event.target.checked })}
          />
          <span>
            Predecir también el pichichi
            {draft.poolFormat === 'MATCH_DAY'
              ? ' (se elige antes del primer partido y puntúa al terminar la liga)'
              : ''}
          </span>
        </label>
      )}
      <fieldset className="create-league-fieldset">
        <legend className="sr-only">Puntuación</legend>
        <div className="create-league-options is-row">
          <OptionCard
            name="cl-scoring"
            value="default"
            checked={!draft.customScoring}
            onChange={() => update({ customScoring: false })}
            title="Por defecto"
          />
          <OptionCard
            name="cl-scoring"
            value="custom"
            checked={draft.customScoring}
            onChange={() => update({ customScoring: true })}
            title="Personalizar"
          />
        </div>
      </fieldset>
      <ScoringRulesPanel
        scoring={scoring}
        draft={draft.customScoring ? draft.scoring : null}
        onChange={(key, value) => update({ scoring: { ...draft.scoring, [key]: value } })}
      />
      {draft.customScoring && (
        <button
          type="button"
          className="glass-btn create-league-small-btn"
          onClick={() => {
            const previous = draft.scoring;
            update({ scoring: toDraft(defaults) });
            undoToast('Puntuación restablecida', () => update({ scoring: previous }));
          }}
        >
          <RotateCcw size={14} aria-hidden="true" />
          Restaurar valores por defecto
        </button>
      )}
      <FieldError fieldId={FIELD_IDS.scoring} message={errors.scoring} />
    </div>
  );
}

/** Paso 3: cierre, puntuación, cuota y visibilidad. Todo se puede cambiar después en Administrar. */
export default function RulesStep(props: StepProps) {
  const { draft, update } = props;
  return (
    <>
      <StepSection id="cl-lock" title="Cierre de predicciones">
        <LockSection {...props} />
      </StepSection>
      <StepSection id="cl-scoring" title="Puntuación">
        <ScoringSection {...props} />
      </StepSection>
      <StepSection id="cl-fee" title="Cuota de inscripción">
        <label className="create-league-check">
          <input
            type="checkbox"
            checked={draft.entryFee}
            onChange={(event) => update({ entryFee: event.target.checked })}
          />
          <span>
            La liga tiene cuota
            <span className="create-league-hint">
              Se paga fuera de PorrApp; tú marcas quién ha pagado.
            </span>
          </span>
        </label>
      </StepSection>
    </>
  );
}
