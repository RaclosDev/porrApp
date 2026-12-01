import { useState } from 'react';
import type {
  BoardField,
  BoardRules,
  BoardSheet,
  FieldScope,
  FieldType,
} from '../../services/endpoints/board';
import { FORMS, POINT_SYSTEMS, formOf, pointSystemOf, type PointSystemId } from './boardFormat';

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

const WEIGHTS = [
  { value: 1, label: 'Como cualquier otro' },
  { value: 2, label: 'Cuenta doble' },
  { value: 3, label: 'Cuenta triple' },
];

/** Lo que pide y lo que hace cada uno en una ronda de bazas pedidas. */
const BID_FIELDS: BoardField[] = [
  { key: 'bid', label: 'Pide', scope: 'ROUND', type: 'NUMBER', options: null },
  { key: 'made', label: 'Hace', scope: 'ROUND', type: 'NUMBER', options: null },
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

const listOf = (text: string) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * Cómo se apunta un juego: nombre, manera de apuntar, reglas (quién gana, objetivo, rondas, parejas),
 * puntos de liga y datos extra. Todo salvo el nombre y la manera de apuntar es opcional.
 */
export default function GameEditor({ initial, submitLabel, busy, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(initial.name);
  const [formId, setFormId] = useState(() => formOf(initial.sheet, initial.rules).id);
  const [rules, setRules] = useState<BoardRules>(initial.rules ?? {});
  const [system, setSystem] = useState<PointSystemId>(() => pointSystemOf(initial.rules ?? {}));
  const [customTable, setCustomTable] = useState((initial.rules?.leaguePoints ?? []).join(', '));
  const [categories, setCategories] = useState(() =>
    initial.rules?.mode === 'CATEGORIES'
      ? (initial.rules.fields ?? [])
          .filter((field) => field.scope === 'ROUND')
          .map((field) => field.label)
          .join(', ')
      : '',
  );
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldScope, setFieldScope] = useState<FieldScope>('PLAYER');
  const [fieldType, setFieldType] = useState<FieldType>('TEXT');
  const [fieldOptions, setFieldOptions] = useState('');
  const form = FORMS.find((item) => item.id === formId) ?? FORMS[0];
  const { sheet, mode } = form;
  // En bazas y categorías, los contadores por ronda los pone la propia manera de apuntar.
  const ownsRounds = mode === 'BIDS' || mode === 'CATEGORIES';
  const fields = (rules.fields ?? []).filter((field) => !ownsRounds || field.scope !== 'ROUND');
  const scopes = ownsRounds ? SCOPES.filter((scope) => scope.value !== 'ROUND') : SCOPES;
  const scope = scopes.some((item) => item.value === fieldScope) ? fieldScope : 'PLAYER';
  const set = (patch: Partial<BoardRules>) => setRules((current) => ({ ...current, ...patch }));
  const usesPoints =
    (!mode || mode === 'CATEGORIES') &&
    (sheet === 'ROUND_POINTS' || sheet === 'FINAL' || sheet === 'VERSUS' || sheet === 'SETS');
  const usesTarget = !mode && sheet !== 'WINNER' && sheet !== 'FINAL' && sheet !== 'COOP';
  const usesRounds =
    sheet === 'ROUND_WINS' || (sheet === 'ROUND_POINTS' && (!mode || mode === 'BIDS'));
  const systemInfo = POINT_SYSTEMS.find((item) => item.id === system) ?? POINT_SYSTEMS[0];
  const categoryList = listOf(categories);
  const ready =
    name.trim() !== '' &&
    (mode !== 'COUNTDOWN' || (rules.start ?? 0) >= 2) &&
    (mode !== 'CATEGORIES' || categoryList.length > 0);

  const addField = () => {
    const label = fieldLabel.trim();
    if (!label) return;
    let key = slug(label);
    while (fields.some((field) => field.key === key)) key = `${key}-2`;
    const type: FieldType = scope === 'ROUND' ? 'NUMBER' : fieldType;
    const options = type === 'CHOICE' ? listOf(fieldOptions) : null;
    const field: BoardField = { key, label, scope, type, options };
    set({ fields: [...fields, field] });
    setFieldLabel('');
    setFieldOptions('');
  };

  /** Los apartados escritos, como contadores con clave propia. */
  const categoryFields = (): BoardField[] => {
    const taken = new Set(fields.map((field) => field.key));
    return categoryList.slice(0, 12 - fields.length).map((label) => {
      let key = slug(label);
      while (taken.has(key)) key = `${key}-2`;
      taken.add(key);
      return { key, label, scope: 'ROUND', type: 'NUMBER', options: null };
    });
  };

  const submit = () => {
    const table =
      system === 'CUSTOM'
        ? customTable
            .split(/[,\s]+/)
            .filter(Boolean)
            .map(Number)
            .filter((value) => Number.isFinite(value) && value >= 0)
            .map(Math.round)
        : (systemInfo.table ?? []);
    const next: BoardRules = {
      ...rules,
      mode,
      fields,
      start: null,
      leagueSystem: system === 'SIZE' || system === 'GAME' || system === 'MANUAL' ? system : null,
      leaguePoints: table.length ? table : null,
      weight: system !== 'MANUAL' && (rules.weight ?? 1) > 1 ? rules.weight : null,
      attendancePoint: system !== 'MANUAL' && rules.attendancePoint ? true : null,
    };
    if (mode) Object.assign(next, { target: null, atTarget: null });
    if (!usesRounds) next.rounds = null;
    if (mode === 'COUNTDOWN') {
      const start = rules.start ?? 0;
      const out = rules.atTarget === 'OUT';
      Object.assign(next, {
        start,
        direction: out ? 'LOW' : 'HIGH',
        atTarget: out ? 'OUT' : 'WIN',
        // Quien se queda a cero cae: el motor echa a quien pasa del objetivo.
        target: out ? start - 1 : start,
      });
    }
    if (mode === 'ELIMINATION' || mode === 'BIDS' || mode === 'CHIPS') next.direction = 'HIGH';
    if (mode === 'TIME') next.direction = 'LOW';
    if (mode === 'BIDS') next.fields = [...fields, ...BID_FIELDS];
    if (mode === 'CATEGORIES') next.fields = [...fields, ...categoryFields()];
    onSubmit({ name: name.trim(), sheet, rules: next });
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
          {FORMS.map((option) => (
            <label
              key={option.id}
              className={`board-sheet-option${formId === option.id ? ' is-on' : ''}`}
            >
              <input
                type="radio"
                name="sheet"
                value={option.id}
                checked={formId === option.id}
                onChange={() => setFormId(option.id)}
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
        {mode === 'COUNTDOWN' && (
          <>
            <label className="board-label">
              Cada uno empieza con
              <input
                className="glass-input"
                inputMode="numeric"
                value={rules.start ?? ''}
                onChange={(event) => set({ start: numberOrNull(event.target.value) })}
                placeholder="301, 20 vidas…"
              />
            </label>
            <label className="board-label">
              Quien llega a cero
              <select
                className="glass-input"
                value={rules.atTarget === 'OUT' ? 'OUT' : 'WIN'}
                onChange={(event) => set({ atTarget: event.target.value as 'WIN' | 'OUT' })}
              >
                <option value="WIN">Gana la partida</option>
                <option value="OUT">Queda fuera</option>
              </select>
            </label>
          </>
        )}
        {mode === 'CATEGORIES' && (
          <label className="board-label">
            Apartados (separados por comas)
            <input
              className="glass-input"
              value={categories}
              onChange={(event) => setCategories(event.target.value)}
              placeholder="Militar, Monedas, Maravilla, Ciencia"
            />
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
        {usesTarget && sheet === 'ROUND_POINTS' && rules.target ? (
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
        {usesRounds && (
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
      </div>
      {mode === 'BIDS' && (
        <p className="poker-note">
          Acertar las bazas pedidas da 10 puntos y 5 más por cada baza; fallar resta 5 por cada baza
          de diferencia.
        </p>
      )}

      <fieldset className="board-fieldset">
        <legend className="board-label">Puntos de liga</legend>
        <div className="board-grid-2">
          <label className="board-label">
            Cómo se reparten
            <select
              className="glass-input"
              value={system}
              onChange={(event) => setSystem(event.target.value as PointSystemId)}
            >
              {POINT_SYSTEMS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          {system === 'CUSTOM' && (
            <label className="board-label">
              Puntos por puesto
              <input
                className="glass-input"
                value={customTable}
                onChange={(event) => setCustomTable(event.target.value)}
                placeholder="4, 2, 1"
              />
            </label>
          )}
          {system !== 'MANUAL' && (
            <label className="board-label">
              Peso del juego
              <select
                className="glass-input"
                value={rules.weight ?? 1}
                onChange={(event) => set({ weight: Number(event.target.value) })}
              >
                {WEIGHTS.map((weight) => (
                  <option key={weight.value} value={weight.value}>
                    {weight.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="poker-note">{systemInfo.hint}</p>
        {system !== 'MANUAL' && (
          <label className="board-check">
            <input
              type="checkbox"
              checked={!!rules.attendancePoint}
              onChange={(event) => set({ attendancePoint: event.target.checked })}
            />
            Punto por venir: 1 más a todo el que juega
          </label>
        )}
      </fieldset>

      <fieldset className="board-fieldset">
        <legend className="board-label">Datos extra (opcional)</legend>
        <p className="poker-note">
          Cosas que no deciden quién gana pero queréis guardar: color, facción, mazo, quién empezó,
          órdagos…
        </p>
        {fields.length > 0 && (
          <ul className="board-chip-list">
            {fields.map((field) => (
              <li key={field.key} className="board-chip is-static">
                {field.label}
                <span className="board-chip-sub">
                  {SCOPES.find((item) => item.value === field.scope)?.label}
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
              value={scope}
              onChange={(event) => setFieldScope(event.target.value as FieldScope)}
            >
              {scopes.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          {scope !== 'ROUND' && (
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
          {scope !== 'ROUND' && fieldType === 'CHOICE' && (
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
          disabled={busy || !ready}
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
