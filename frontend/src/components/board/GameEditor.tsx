import { useState } from 'react';
import type {
  BoardField,
  BoardRules,
  BoardSheet,
  FieldScope,
  FieldType,
} from '../../services/endpoints/board';
import { SHEETS } from './boardFormat';

interface GameDraftValue {
  name: string;
  sheet: BoardSheet;
  rules: BoardRules;
}

interface Props {
  initial: GameDraftValue;
  submitLabel: string;
  busy: boolean;
  onSubmit: (value: GameDraftValue) => void;
  onCancel?: () => void;
}

const SCOPES: { value: FieldScope; label: string }[] = [
  { value: 'PLAYER', label: 'De cada jugador' },
  { value: 'MATCH', label: 'De la partida' },
  { value: 'ROUND', label: 'Contador por ronda' },
];

const TYPES: { value: FieldType; label: string }[] = [
  { value: 'TEXT', label: 'Texto' },
  { value: 'CHOICE', label: 'Lista' },
  { value: 'NUMBER', label: 'Número' },
  { value: 'BOOL', label: 'Sí/no' },
];

const numberOrNull = (text: string) => {
  const value = Number(text);
  return text.trim() === '' || !Number.isFinite(value) || value <= 0 ? null : Math.round(value);
};

const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'dato';

/**
 * Cómo se apunta un juego: nombre, hoja, reglas (quién gana, objetivo, rondas, parejas), puntos de
 * liga y datos extra. Todo salvo el nombre y la hoja es opcional.
 */
export default function GameEditor({ initial, submitLabel, busy, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(initial.name);
  const [sheet, setSheet] = useState<BoardSheet>(initial.sheet);
  const [rules, setRules] = useState<BoardRules>(initial.rules ?? {});
  const [leaguePoints, setLeaguePoints] = useState((initial.rules?.leaguePoints ?? []).join(', '));
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldScope, setFieldScope] = useState<FieldScope>('PLAYER');
  const [fieldType, setFieldType] = useState<FieldType>('TEXT');
  const [fieldOptions, setFieldOptions] = useState('');
  const fields = rules.fields ?? [];
  const set = (patch: Partial<BoardRules>) => setRules((current) => ({ ...current, ...patch }));
  const usesPoints =
    sheet === 'ROUND_POINTS' || sheet === 'FINAL' || sheet === 'VERSUS' || sheet === 'SETS';
  const usesTarget = sheet !== 'WINNER' && sheet !== 'FINAL' && sheet !== 'COOP';

  const addField = () => {
    const label = fieldLabel.trim();
    if (!label) return;
    let key = slug(label);
    while (fields.some((field) => field.key === key)) key = `${key}-2`;
    const type: FieldType = fieldScope === 'ROUND' ? 'NUMBER' : fieldType;
    const options =
      type === 'CHOICE'
        ? fieldOptions
            .split(',')
            .map((option) => option.trim())
            .filter(Boolean)
        : null;
    const field: BoardField = { key, label, scope: fieldScope, type, options };
    set({ fields: [...fields, field] });
    setFieldLabel('');
    setFieldOptions('');
  };

  const submit = () => {
    const table = leaguePoints
      .split(/[,\s]+/)
      .map((part) => Number(part))
      .filter((value) => Number.isFinite(value) && value >= 0)
      .map(Math.round);
    onSubmit({
      name: name.trim(),
      sheet,
      rules: { ...rules, leaguePoints: table.length ? table : null },
    });
  };

  return (
    <div className="board-editor">
      <label className="board-label">
        Nombre
        <input
          className="glass-input"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          placeholder="Chinchón, Catán, Magic…"
        />
      </label>

      <fieldset className="board-fieldset">
        <legend className="board-label">Cómo se apunta</legend>
        <div className="board-sheet-options">
          {SHEETS.map((option) => (
            <label
              key={option.value}
              className={`board-sheet-option${sheet === option.value ? ' is-on' : ''}`}
            >
              <input
                type="radio"
                name="sheet"
                value={option.value}
                checked={sheet === option.value}
                onChange={() => setSheet(option.value)}
              />
              <span className="board-sheet-name">{option.label}</span>
              <span className="board-sheet-hint">{option.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="board-grid-2">
        {usesPoints && (
          <label className="board-label">
            Gana
            <select
              className="glass-input"
              value={rules.direction ?? 'HIGH'}
              onChange={(event) => set({ direction: event.target.value as 'HIGH' | 'LOW' })}
            >
              <option value="HIGH">Quien más puntos</option>
              <option value="LOW">Quien menos puntos</option>
            </select>
          </label>
        )}
        {sheet !== 'COOP' && (
          <label className="board-label">
            Se juega
            <select
              className="glass-input"
              value={rules.teams ?? 'SOLO'}
              onChange={(event) => set({ teams: event.target.value as BoardRules['teams'] })}
            >
              <option value="SOLO">Cada uno por su cuenta</option>
              <option value="TEAMS">Por parejas o equipos</option>
              <option value="FACTIONS">Por bandos (al acabar)</option>
            </select>
          </label>
        )}
        {sheet === 'SETS' && (
          <label className="board-label">
            Puntos para cerrar un juego
            <input
              className="glass-input"
              inputMode="numeric"
              value={rules.setPoints ?? ''}
              onChange={(event) => set({ setPoints: numberOrNull(event.target.value) })}
              placeholder="40 en el mus"
            />
          </label>
        )}
        {usesTarget && (
          <label className="board-label">
            {sheet === 'ROUND_POINTS'
              ? 'Objetivo de puntos'
              : sheet === 'SETS'
                ? 'Juegos para ganar'
                : sheet === 'VERSUS'
                  ? 'Al mejor de… (partidas para ganar)'
                  : 'Rondas para ganar'}
            <input
              className="glass-input"
              inputMode="numeric"
              value={rules.target ?? ''}
              onChange={(event) => set({ target: numberOrNull(event.target.value) })}
              placeholder="Opcional"
            />
          </label>
        )}
        {sheet === 'ROUND_POINTS' && rules.target ? (
          <label className="board-label">
            Al llegar al objetivo
            <select
              className="glass-input"
              value={rules.atTarget ?? 'WIN'}
              onChange={(event) => set({ atTarget: event.target.value as 'WIN' | 'OUT' })}
            >
              <option value="WIN">Se acaba la partida</option>
              <option value="OUT">Quien se pasa queda fuera</option>
            </select>
          </label>
        ) : null}
        {(sheet === 'ROUND_POINTS' || sheet === 'ROUND_WINS') && (
          <label className="board-label">
            Rondas fijas
            <input
              className="glass-input"
              inputMode="numeric"
              value={rules.rounds ?? ''}
              onChange={(event) => set({ rounds: numberOrNull(event.target.value) })}
              placeholder="Opcional"
            />
          </label>
        )}
        <label className="board-label">
          Puntos de liga por puesto
          <input
            className="glass-input"
            value={leaguePoints}
            onChange={(event) => setLeaguePoints(event.target.value)}
            placeholder="3, 1 (por defecto)"
          />
        </label>
      </div>

      <fieldset className="board-fieldset">
        <legend className="board-label">Datos extra (opcional)</legend>
        <p className="tracker-note">
          Cosas que no deciden quién gana pero queréis guardar: color, facción, mazo, quién empezó,
          órdagos…
        </p>
        {fields.length > 0 && (
          <ul className="board-chip-list">
            {fields.map((field) => (
              <li key={field.key} className="board-chip is-static">
                {field.label}
                <span className="board-chip-sub">
                  {SCOPES.find((scope) => scope.value === field.scope)?.label}
                </span>
                <button
                  type="button"
                  className="board-chip-x"
                  aria-label={`Quitar ${field.label}`}
                  onClick={() => set({ fields: fields.filter((item) => item.key !== field.key) })}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="board-grid-2">
          <label className="board-label">
            Nombre del dato
            <input
              className="glass-input"
              value={fieldLabel}
              maxLength={40}
              onChange={(event) => setFieldLabel(event.target.value)}
              placeholder="Facción"
            />
          </label>
          <label className="board-label">
            De
            <select
              className="glass-input"
              value={fieldScope}
              onChange={(event) => setFieldScope(event.target.value as FieldScope)}
            >
              {SCOPES.map((scope) => (
                <option key={scope.value} value={scope.value}>
                  {scope.label}
                </option>
              ))}
            </select>
          </label>
          {fieldScope !== 'ROUND' && (
            <label className="board-label">
              Tipo
              <select
                className="glass-input"
                value={fieldType}
                onChange={(event) => setFieldType(event.target.value as FieldType)}
              >
                {TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {fieldScope !== 'ROUND' && fieldType === 'CHOICE' && (
            <label className="board-label">
              Opciones (separadas por comas)
              <input
                className="glass-input"
                value={fieldOptions}
                onChange={(event) => setFieldOptions(event.target.value)}
                placeholder="Rojo, Azul, Verde"
              />
            </label>
          )}
        </div>
        <button type="button" className="glass-btn create-league-small-btn" onClick={addField}>
          Añadir dato
        </button>
      </fieldset>

      <div className="tracker-actions">
        <button
          type="button"
          className="glass-btn primary-btn"
          disabled={busy || !name.trim()}
          onClick={submit}
        >
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="glass-btn" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </div>
  );
}
