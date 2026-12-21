import type { LeagueScoring, ScoringRuleKey } from '../../types/api';
import {
  leagueScoringSections,
  scoringFieldError,
  type ScoringDraft,
} from '../../utils/scoringRules';
import { allowsDraw } from '../../utils/matchday';

/** Cómo se juega superviviente con las vidas y la regla del empate de esta liga. */
function survivorRules(lives: number, drawSurvives: boolean, draws: boolean, weeks: boolean) {
  // La NFL se juega por semanas.
  const round = weeks ? 'semana' : 'jornada';
  const survive = !draws
    ? `Si gana, superas la ${round}; si pierde, fallas`
    : drawSurvives
      ? `Si gana o empata, superas la ${round}`
      : `Si gana, superas la ${round}; si empata o pierde, fallas`;
  const fail =
    lives > 1
      ? `Cada fallo te quita una vida y con la última quedas eliminado: empiezas con ${lives}.`
      : 'Al primer fallo quedas eliminado.';
  return `Cada ${round} eliges un equipo, sin repetir. ${survive}. ${fail} No elegir cuenta como fallo. Gana quien supere más ${round}s.`;
}

/**
 * Cuánto da cada acierto según el formato de la liga. Con `draft` y `onChange` cada valor es un
 * campo que edita el administrador; sin ellos es una tabla de solo lectura.
 */
export default function ScoringRulesPanel({
  scoring,
  draft,
  onChange,
}: {
  scoring: LeagueScoring;
  draft?: ScoringDraft | null;
  onChange?: (key: ScoringRuleKey, value: string) => void;
}) {
  const editing = Boolean(draft && onChange);
  // En tenis los sets y en el LoL el resultado de la serie sí puntúan: la pausa del resultado exacto
  // es del fútbol.
  const signOnly =
    (scoring.matchSignOnly ?? true) &&
    scoring.sport !== 'TENNIS' &&
    scoring.sport !== 'LEAGUE_OF_LEGENDS';
  const winnerOnly = !allowsDraw(scoring.sport);
  // Una serie del LoL nunca acaba en empate: la regla del empate no pinta nada.
  const seriesOnly = scoring.sport === 'LEAGUE_OF_LEGENDS';
  const sections = leagueScoringSections(scoring);
  const current = (key: ScoringRuleKey) =>
    draft?.[key] ?? String(scoring.rules[key] ?? scoring.defaults[key]);

  return (
    <div className="scoring-panel">
      {scoring.poolFormat === 'SURVIVOR' && (
        <p className="field-hint">
          {survivorRules(
            Number(current('survivorLives')) || 1,
            current('survivorDrawSurvives') === '1',
            !seriesOnly,
            scoring.sport === 'AMERICAN_FOOTBALL',
          )}
        </p>
      )}
      {scoring.poolFormat === 'MATCH_DAY' && scoring.fights && (
        <p className="field-hint">
          Un empate, una pelea sin resultado o cancelada no dan puntos. Si cambia un rival, esa
          predicción se anula.
        </p>
      )}
      {scoring.poolFormat === 'MATCH_DAY' && signOnly && !winnerOnly && (
        <p className="field-hint">
          Por ahora solo puntúa el 1X2. El resultado exacto y la diferencia de goles están pausados.
        </p>
      )}
      {sections.map((section) => (
        <section
          key={section.id}
          className="scoring-section"
          aria-labelledby={`scoring-${section.id}`}
        >
          <h4 id={`scoring-${section.id}`}>{section.title}</h4>
          <dl className="scoring-rows">
            {section.fields.map(({ key, label, hint, kind = 'points' }) => {
              const paused =
                signOnly && (key === 'exactScorePoints' || key === 'goalDiffBonusPoints');
              // Lo pausado no da puntos: al leer las reglas basta con el aviso de arriba.
              if (paused && !editing) return null;
              const inputId = `scoring-input-${key}`;
              const value = current(key);
              const error = editing ? scoringFieldError(key, value, scoring.maxPoints) : null;
              const defaultValue = scoring.defaults[key];
              const changedFromDefault = editing && !error && Number(value) !== defaultValue;
              const shown = (raw: number | string) =>
                kind === 'toggle' ? (Number(raw) === 1 ? 'Sí' : 'No') : String(raw);
              return (
                <div key={key} className="scoring-row">
                  <dt className="scoring-row-text">
                    {editing ? (
                      <label htmlFor={inputId} className="field-label">
                        {label}
                      </label>
                    ) : (
                      <span className="field-label">{label}</span>
                    )}
                    {hint && (
                      <span className="field-hint" id={`${inputId}-hint`}>
                        {paused
                          ? `No se usa en esta liga (solo se predice el signo). ${hint}`
                          : hint}
                      </span>
                    )}
                    {error && (
                      <span className="field-error" id={`${inputId}-error`}>
                        {error}
                      </span>
                    )}
                    {changedFromDefault && (
                      <span className="scoring-row-default">
                        Por defecto: {shown(defaultValue)}
                      </span>
                    )}
                  </dt>
                  <dd className="scoring-row-value">
                    {editing && kind === 'toggle' ? (
                      <input
                        id={inputId}
                        className="scoring-toggle"
                        type="checkbox"
                        checked={value === '1'}
                        aria-describedby={`${inputId}-hint`}
                        onChange={(event) => onChange?.(key, event.target.checked ? '1' : '0')}
                      />
                    ) : editing ? (
                      <span className="scoring-input-wrap">
                        <input
                          id={inputId}
                          className="glass-input scoring-input"
                          type="number"
                          disabled={paused}
                          inputMode="numeric"
                          min={kind === 'count' ? 1 : 0}
                          max={kind === 'count' ? 10 : scoring.maxPoints}
                          step={1}
                          value={value}
                          aria-invalid={Boolean(error)}
                          aria-describedby={error ? `${inputId}-error` : undefined}
                          onChange={(event) => onChange?.(key, event.target.value)}
                        />
                        {kind === 'points' && <span aria-hidden="true">pts</span>}
                      </span>
                    ) : (
                      <span className="scoring-points">
                        {paused ? (
                          'Pausado'
                        ) : kind === 'points' ? (
                          <>
                            {scoring.rules[key]} <span>pts</span>
                          </>
                        ) : (
                          shown(scoring.rules[key] ?? scoring.defaults[key])
                        )}
                      </span>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </div>
  );
}
