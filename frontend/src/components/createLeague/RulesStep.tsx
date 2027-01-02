import { RotateCcw } from 'lucide-react';
import ScoringRulesPanel from '../league/ScoringRulesPanel';
import { toDraft } from '../../utils/scoringRules';
import { LOCK_UNIT_ITEMS, seasonLockText, type LockUnit } from '../groups/custom/lockModes';
import Field from '../Field';
import SelectMenu from '../SelectMenu';
import { undoToast } from '../../utils/undoToast';
import { roundNounOf } from './draft/fee';
import {
  isFightNights,
  paysByRound,
  pichichiApplies,
  playsRounds,
  scoringEditable,
} from './draft/leagueDraft';
import { lockModesFor } from './draft/lock';
import { draftScoring } from './draft/scoring';
import { errorId, FIELD_IDS } from './draft/validation';
import { toLocalInput } from '../../utils/deviceTime';
import { FieldError, OptionCard, StepSection } from './parts';
import type { StepProps } from './useLeagueDraft';

/** `YYYY-MM-DDTHH:mm` de ahora, para el mínimo del selector de fecha. */
const nowLocal = () => toLocalInput(new Date());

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

function ScoringSection({ draft, update, errors, ctx }: StepProps) {
  if (!scoringEditable(draft)) return null;
  const scoring = draftScoring(draft, ctx);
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
            update({ scoring: toDraft(scoring.defaults) });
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

/** Cómo se paga: nada, una vez o, en una liga por jornadas, cada jornada de un saldo. */
function FeeSection({ draft, update, errors, ctx }: StepProps) {
  const noun = roundNounOf(draft, ctx);
  const byRound = paysByRound(draft);
  return (
    <>
      <fieldset className="create-league-fieldset">
        <legend className="sr-only">Cómo se paga la cuota</legend>
        <div className="create-league-options">
          <OptionCard
            name="cl-fee"
            value="none"
            checked={!draft.entryFee}
            onChange={() => update({ entryFee: false })}
            title="Sin cuota"
          />
          <OptionCard
            name="cl-fee"
            value="once"
            checked={draft.entryFee && !byRound}
            onChange={() => update({ entryFee: true, feeByRound: false })}
            title="Pago único"
            description="Marcas quién ha pagado."
          />
          {playsRounds(draft) && (
            <OptionCard
              name="cl-fee"
              value="round"
              checked={byRound}
              onChange={() => update({ entryFee: true, feeByRound: true })}
              title={`Por ${noun}s`}
              description={`Cada uno tiene un saldo: apuntas lo que te da y cada ${noun} le descuenta la cuota.`}
            />
          )}
        </div>
      </fieldset>
      {byRound && (
        <Field
          id={FIELD_IDS.roundFee}
          label={`Cuota por ${noun}, en euros`}
          hint="El bote de cada una es para quien la gana. Se cambia en Premios."
          error={errors.roundFee}
        >
          {(control) => (
            <input
              {...control}
              className="glass-input create-league-amount"
              inputMode="decimal"
              autoComplete="off"
              maxLength={8}
              value={draft.roundFee}
              onChange={(event) => update({ roundFee: event.target.value })}
            />
          )}
        </Field>
      )}
      {draft.entryFee && <p className="create-league-hint">El dinero se mueve fuera de PorrApp.</p>}
    </>
  );
}

/** Paso 3: cierre, puntuación, cuota y visibilidad. Todo se puede cambiar después en Administrar. */
export default function RulesStep(props: StepProps) {
  return (
    <>
      <StepSection id="cl-lock" title="Cierre de predicciones">
        <LockSection {...props} />
      </StepSection>
      <StepSection id="cl-scoring" title="Puntuación">
        <ScoringSection {...props} />
      </StepSection>
      <StepSection id="cl-fee" title="Cuota">
        <FeeSection {...props} />
      </StepSection>
    </>
  );
}
