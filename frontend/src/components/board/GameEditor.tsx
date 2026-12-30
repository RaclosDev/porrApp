import { ChevronDown, Plus } from 'lucide-react';
import SelectMenu from '../SelectMenu';
import { useRef, useState } from 'react';
import type {
  BoardField,
  BoardRules,
  BoardSheet,
  FieldScope,
  FieldType,
} from '../../services/endpoints/board';
import {
  FORMS,
  POINT_SYSTEMS,
  formOf,
  gamePointsFit,
  pointSystemHint,
  pointSystemOf,
  type PointSystemId,
} from './boardFormat';
import { parseWhole } from './sheet/entryValues';
import Field from '../Field';
import StepField from './StepField';
import { useBackToClose } from '../../hooks/useBackToClose';
import { confirmAction } from '../../utils/confirmAction';
import { leaveDialog, useUnsavedChanges } from '../../utils/unsavedChanges';

interface GameDraftValue {
  name: string;
  sheet: BoardSheet;
  rules: BoardRules;
}

interface Props {
  initial: GameDraftValue;
  submitLabel: string;
  busy: boolean;
  /** Un juego que la liga ya tiene: sus reglas primero, y se sale cerrando la hoja. */
  known?: boolean;
  onSubmit: (value: GameDraftValue) => void;
  onCancel: () => void;
}

const SCOPES: { value: FieldScope; label: string; short: string }[] = [
  { value: 'PLAYER', label: 'Cada jugador', short: 'Jugador' },
  { value: 'MATCH', label: 'La partida', short: 'Partida' },
  { value: 'ROUND', label: 'Cada ronda', short: 'Ronda' },
];

const TYPES: { value: FieldType; label: string }[] = [
  { value: 'TEXT', label: 'Texto' },
  { value: 'CHOICE', label: 'Lista' },
  { value: 'NUMBER', label: 'Número' },
  { value: 'BOOL', label: 'Sí/no' },
];

const UNSAVED_GAME = 'El juego tiene cambios sin guardar.';

/** Tope del servidor para apartados y datos extra juntos. */
const MAX_FIELDS = 12;

const WEIGHTS = [
  { value: 1, label: 'Normal' },
  { value: 2, label: 'Doble' },
  { value: 3, label: 'Triple' },
];

/** Lo que pide y lo que hace cada uno en una ronda de bazas pedidas. */
const BID_FIELDS: BoardField[] = [
  { key: 'bid', label: 'Pide', scope: 'ROUND', type: 'NUMBER', options: null },
  { key: 'made', label: 'Hace', scope: 'ROUND', type: 'NUMBER', options: null },
];

const NUMBERS = ['target', 'rounds', 'setPoints', 'start'] as const;
type NumberKey = (typeof NUMBERS)[number];

const STEP_NAMES: Record<NumberKey, string> = {
  target: 'la meta',
  rounds: 'las rondas',
  setPoints: 'los puntos del juego',
  start: 'la salida',
};

/** En bazas y categorías, los contadores por ronda los pone la propia manera de apuntar. */
const ownsRoundsIn = (mode: BoardRules['mode']) => mode === 'BIDS' || mode === 'CATEGORIES';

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
export default function GameEditor({
  initial,
  submitLabel,
  busy,
  known = false,
  onSubmit,
  onCancel,
}: Props) {
  const [name, setName] = useState(initial.name);
  const [formId, setFormId] = useState(() => formOf(initial.sheet, initial.rules).id);
  // Sin los contadores de esa manera de apuntar: al guardar se ponen, y al cambiar a otra no se quedan.
  const [rules, setRules] = useState<BoardRules>(() => ({
    ...initial.rules,
    fields: ownsRoundsIn(initial.rules?.mode)
      ? initial.rules.fields?.filter((field) => field.scope !== 'ROUND')
      : initial.rules?.fields,
  }));
  // Lo escrito tal cual: «1,5» se avisa en vez de quedarse en 5 o en 15.
  const [texts, setTexts] = useState(
    () =>
      Object.fromEntries(NUMBERS.map((key) => [key, String(initial.rules?.[key] ?? '')])) as Record<
        NumberKey,
        string
      >,
  );
  const number = (key: NumberKey) => {
    const value = parseWhole(texts[key]);
    return value === null || value > 0 ? value : NaN;
  };
  const [chosenSystem, setSystem] = useState<PointSystemId>(() =>
    pointSystemOf(initial.rules ?? {}),
  );
  const [customTable, setCustomTable] = useState(
    (initial.rules?.leaguePoints ?? [3, 1]).join(', '),
  );
  const [categories, setCategories] = useState(() =>
    initial.rules?.mode === 'CATEGORIES'
      ? (initial.rules.fields ?? [])
          .filter((field) => field.scope === 'ROUND')
          .map((field) => field.label)
          .join(', ')
      : '',
  );
  const [extraOpen] = useState(
    () => initial.rules?.fields?.some((field) => field.scope !== 'ROUND') ?? false,
  );
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldScope, setFieldScope] = useState<FieldScope>('PLAYER');
  const [fieldType, setFieldType] = useState<FieldType>('TEXT');
  const [fieldOptions, setFieldOptions] = useState('');
  const written = JSON.stringify([
    [name, formId, rules, texts, chosenSystem, customTable, categories],
    [fieldLabel, fieldScope, fieldType, fieldOptions],
  ]);
  const [start] = useState(written);
  const dirty = written !== start;
  useUnsavedChanges(dirty, UNSAVED_GAME);
  const asking = useRef(false);
  /** Cierra el editor; con cambios sin guardar, pregunta antes. */
  const leave = async () => {
    if (asking.current) return;
    asking.current = dirty;
    const go = !dirty || (await confirmAction(leaveDialog(UNSAVED_GAME)));
    asking.current = false;
    if (go) onCancel();
  };
  // Guardando no se cierra: «Atrás» espera a que acabe.
  useBackToClose(() => {
    if (!busy) void leave();
  });
  // Las trece maneras de apuntar, plegadas: se ve la elegida.
  const [choosing, setChoosing] = useState(false);
  const form = FORMS.find((item) => item.id === formId) ?? FORMS[0];
  const { sheet, mode } = form;
  const ownsRounds = ownsRoundsIn(mode);
  const allFields = rules.fields ?? [];
  const fields = allFields.filter((field) => !ownsRounds || field.scope !== 'ROUND');
  const scopes = ownsRounds ? SCOPES.filter((scope) => scope.value !== 'ROUND') : SCOPES;
  const scope = scopes.some((item) => item.value === fieldScope) ? fieldScope : 'PLAYER';
  const set = (patch: Partial<BoardRules>) => setRules((current) => ({ ...current, ...patch }));
  const usesPoints =
    (!mode || mode === 'CATEGORIES') &&
    (sheet === 'ROUND_POINTS' || sheet === 'FINAL' || sheet === 'VERSUS');
  const usesTarget = !mode && sheet !== 'WINNER' && sheet !== 'FINAL' && sheet !== 'COOP';
  const usesRounds =
    sheet === 'ROUND_WINS' || (sheet === 'ROUND_POINTS' && (!mode || mode === 'BIDS'));
  const out = rules.atTarget === 'OUT';
  const direction =
    mode === 'TIME' || (mode === 'COUNTDOWN' && out)
      ? 'LOW'
      : mode && mode !== 'CATEGORIES'
        ? 'HIGH'
        : // Por juegos o rondas gana quien más se lleva: lo elegido para otra manera de apuntar no vale aquí.
          usesPoints
          ? rules.direction
          : null;
  const systems = POINT_SYSTEMS.filter(
    (item) => item.id !== 'GAME' || gamePointsFit(sheet, { mode, direction }),
  );
  const system = systems.some((item) => item.id === chosenSystem) ? chosenSystem : 'PODIUM';
  const systemInfo = POINT_SYSTEMS.find((item) => item.id === system) ?? POINT_SYSTEMS[0];
  const categoryList = listOf(categories);
  const table =
    system === 'CUSTOM'
      ? customTable.split(/[,;\s]+/).filter(Boolean)
      : (systemInfo.table ?? []).map(String);
  const wrongTable =
    system === 'CUSTOM' &&
    (!table.length ||
      table.length > 20 ||
      table.some((item) => !/^\d+$/.test(item) || +item > 100));
  /** El dato extra que está escrito, aunque no se haya pulsado «Añadir dato». */
  const draftType: FieldType = scope === 'ROUND' ? 'NUMBER' : fieldType;
  const draftOptions = draftType === 'CHOICE' ? listOf(fieldOptions) : null;
  const draftLabel = fieldLabel.trim();
  const noOptions = draftLabel !== '' && draftOptions?.length === 0;
  const extraCategories =
    mode === 'CATEGORIES'
      ? Math.max(0, categoryList.length + fields.length + (draftLabel ? 1 : 0) - MAX_FIELDS)
      : 0;
  const ready =
    extraCategories === 0 &&
    !wrongTable &&
    !noOptions &&
    name.trim() !== '' &&
    !(usesTarget && Number.isNaN(number('target'))) &&
    !(usesRounds && Number.isNaN(number('rounds'))) &&
    !(sheet === 'SETS' && Number.isNaN(number('setPoints'))) &&
    (mode !== 'COUNTDOWN' || (number('start') ?? 0) >= 2) &&
    (mode !== 'CATEGORIES' || categoryList.length > 0);

  const withDraft = (list: BoardField[]): BoardField[] => {
    if (!draftLabel) return list;
    let key = slug(draftLabel);
    while (allFields.some((field) => field.key === key)) key = `${key}-2`;
    return [...list, { key, label: draftLabel, scope, type: draftType, options: draftOptions }];
  };
  const addField = () => {
    if (noOptions) return;
    set({ fields: withDraft(allFields) });
    setFieldLabel('');
    setFieldOptions('');
  };

  /** Los apartados escritos, como contadores con clave propia. */
  const categoryFields = (extra: BoardField[]): BoardField[] => {
    const taken = new Set(extra.map((field) => field.key));
    return categoryList.map((label) => {
      let key = slug(label);
      while (taken.has(key)) key = `${key}-2`;
      taken.add(key);
      return { key, label, scope: 'ROUND', type: 'NUMBER', options: null };
    });
  };

  const submit = () => {
    const extra = withDraft(fields);
    const next: BoardRules = {
      ...rules,
      mode,
      fields: extra,
      direction,
      // Lo que esta manera de apuntar no usa puede venir de otra elegida antes: no se guarda.
      teams: sheet === 'COOP' ? null : rules.teams,
      target: (usesTarget && number('target')) || null,
      atTarget: usesTarget && sheet === 'ROUND_POINTS' ? rules.atTarget : null,
      rounds: (usesRounds && number('rounds')) || null,
      setPoints: (sheet === 'SETS' && number('setPoints')) || null,
      start: null,
      leagueSystem: system === 'SIZE' || system === 'GAME' || system === 'MANUAL' ? system : null,
      leaguePoints: table.length ? table.map(Number) : null,
      weight: system !== 'MANUAL' && (rules.weight ?? 1) > 1 ? rules.weight : null,
      attendancePoint: system !== 'MANUAL' && rules.attendancePoint ? true : null,
    };
    if (mode === 'COUNTDOWN') {
      const start = number('start') ?? 0;
      Object.assign(next, {
        start,
        atTarget: out ? 'OUT' : 'WIN',
        // Quien se queda a cero cae: el motor echa a quien pasa del objetivo.
        target: out ? start - 1 : start,
      });
    }
    if (mode === 'BIDS') next.fields = [...extra, ...BID_FIELDS];
    if (mode === 'CATEGORIES') next.fields = [...extra, ...categoryFields(extra)];
    onSubmit({ name: name.trim(), sheet, rules: next });
  };

  const numberProps = (key: NumberKey) => ({
    name: STEP_NAMES[key],
    value: texts[key],
    onChange: (value: string) => setTexts((current) => ({ ...current, [key]: value })),
    error: Number.isNaN(number(key)) && 'Solo números enteros, desde 1',
  });

  const identity = (
    <>
      <Field label="Nombre">
        <input
          className="glass-input"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          placeholder="Chinchón, Catán, Magic…"
        />
      </Field>

      <fieldset className="board-fieldset">
        <legend className="field-label">Cómo se apunta</legend>
        <details className="board-form-choice" open={choosing}>
          <summary
            onClick={(event) => {
              event.preventDefault();
              setChoosing((open) => !open);
            }}
          >
            <span>
              <span className="board-sheet-name">{form.label}</span>
              <span className="board-sheet-hint">{form.hint}</span>
            </span>
            <ChevronDown size={20} className="board-form-chevron" aria-hidden="true" />
          </summary>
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
                  onClick={(event) => event.detail > 0 && setChoosing(false)}
                />
                <span className="board-sheet-name">{option.label}</span>
                <span className="board-sheet-hint">{option.hint}</span>
              </label>
            ))}
          </div>
        </details>
      </fieldset>
    </>
  );

  return (
    <div className="board-editor">
      {!known && identity}

      <div className="board-grid-2">
        {usesPoints && (
          <Field label="Gana">
            <SelectMenu
              className="glass-input"
              label="Gana"
              value={rules.direction ?? 'HIGH'}
              onChange={(value) => set({ direction: value as 'HIGH' | 'LOW' })}
              items={[
                { value: 'HIGH', label: 'Más puntos' },
                { value: 'LOW', label: 'Menos puntos' },
              ]}
            />
          </Field>
        )}
        {sheet !== 'COOP' && (
          <Field label="Se juega">
            <SelectMenu
              className="glass-input"
              label="Se juega"
              value={rules.teams ?? 'SOLO'}
              onChange={(value) => set({ teams: value as BoardRules['teams'] })}
              items={[
                { value: 'SOLO', label: 'Individual' },
                { value: 'TEAMS', label: 'Por equipos' },
                { value: 'FACTIONS', label: 'Por bandos' },
              ]}
            />
          </Field>
        )}
        {mode === 'COUNTDOWN' && (
          <>
            <StepField label="Cada uno empieza con" {...numberProps('start')} placeholder="–" />
            <Field label="Quien llega a cero">
              <SelectMenu
                className="glass-input"
                label="Quien llega a cero"
                value={out ? 'OUT' : 'WIN'}
                onChange={(value) => set({ atTarget: value as 'WIN' | 'OUT' })}
                items={[
                  { value: 'WIN', label: 'Gana la partida' },
                  { value: 'OUT', label: 'Queda fuera' },
                ]}
              />
            </Field>
          </>
        )}
        {mode === 'CATEGORIES' && (
          <Field label="Apartados (separados por comas)">
            <input
              className="glass-input"
              value={categories}
              onChange={(event) => setCategories(event.target.value)}
              placeholder="Militar, Monedas, Maravilla, Ciencia"
            />
          </Field>
        )}
        {sheet === 'SETS' && (
          <StepField
            label="Puntos para cerrar un juego"
            {...numberProps('setPoints')}
            placeholder="–"
          />
        )}
        {usesTarget && (
          <StepField
            {...numberProps('target')}
            label={
              sheet === 'ROUND_POINTS'
                ? 'Objetivo de puntos'
                : sheet === 'SETS'
                  ? 'Juegos para ganar'
                  : sheet === 'VERSUS'
                    ? 'Partidas para ganar'
                    : 'Rondas para ganar'
            }
            placeholder="–"
          />
        )}
        {usesTarget && sheet === 'ROUND_POINTS' && number('target') ? (
          <Field label="Al llegar al objetivo">
            <SelectMenu
              className="glass-input"
              label="Al llegar al objetivo"
              value={rules.atTarget ?? 'WIN'}
              onChange={(value) => set({ atTarget: value as BoardRules['atTarget'] })}
              items={[
                { value: 'WIN', label: 'Se acaba la partida' },
                { value: 'ALONE', label: 'Se acaba, salvo empate' },
                { value: 'OUT', label: 'Quien se pasa queda fuera' },
              ]}
            />
          </Field>
        ) : null}
        {usesRounds && (
          <StepField label="Rondas fijas" {...numberProps('rounds')} placeholder="–" />
        )}
      </div>
      {extraCategories > 0 && (
        <p className="poker-note board-unbalanced" role="alert">
          Máximo {MAX_FIELDS} {fields.length > 0 ? 'entre apartados y datos extra' : 'apartados'}:{' '}
          {extraCategories === 1 ? 'sobra 1' : `sobran ${extraCategories}`}
        </p>
      )}
      {mode === 'BIDS' && (
        <p className="poker-note">
          Acertar las bazas pedidas da 10 puntos y 5 más por cada baza; fallar resta 5 por cada baza
          de diferencia.
        </p>
      )}

      <fieldset className="board-fieldset">
        <legend className="board-editor-title">Puntos de liga</legend>
        <div className="board-grid-2">
          <Field label="Cómo se reparten">
            <SelectMenu
              className="glass-input"
              label="Cómo se reparten"
              value={system}
              onChange={(value) => setSystem(value as PointSystemId)}
              items={systems.map((item) => ({ value: item.id, label: item.label }))}
            />
          </Field>
          {system === 'CUSTOM' && (
            <Field
              label="Puntos por puesto"
              error={wrongTable && 'Números enteros del 0 al 100, separados por comas'}
            >
              <input
                className="glass-input"
                value={customTable}
                onChange={(event) => setCustomTable(event.target.value)}
                placeholder="4, 2, 1"
              />
            </Field>
          )}
          {system !== 'MANUAL' && (
            <Field label="Peso del juego">
              <SelectMenu
                className="glass-input"
                label="Peso del juego"
                value={String(rules.weight ?? 1)}
                onChange={(value) => set({ weight: Number(value) })}
                items={WEIGHTS.map((weight) => ({
                  value: String(weight.value),
                  label: weight.label,
                }))}
              />
            </Field>
          )}
        </div>
        <p className="poker-note">{pointSystemHint(system, sheet)}</p>
        {system !== 'MANUAL' && (
          <label className="board-switch">
            <span>
              Punto por venir
              <small>1 más a todo el que juega</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={!!rules.attendancePoint}
              onChange={(event) => set({ attendancePoint: event.target.checked })}
            />
          </label>
        )}
      </fieldset>

      <details className="board-fieldset board-extra-data" open={extraOpen}>
        <summary>Datos extra</summary>
        {fields.length > 0 && (
          <ul className="board-chip-list">
            {fields.map((field) => (
              <li key={field.key} className="board-chip is-static">
                {field.label}
                <span className="board-chip-sub">
                  {SCOPES.find((item) => item.value === field.scope)?.short}
                </span>
                <button
                  type="button"
                  className="board-chip-x"
                  aria-label={`Quitar ${field.label}`}
                  onClick={() =>
                    set({ fields: allFields.filter((item) => item.key !== field.key) })
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="board-grid-2">
          <Field label="Nombre del dato">
            <input
              className="glass-input"
              value={fieldLabel}
              maxLength={40}
              onChange={(event) => setFieldLabel(event.target.value)}
              placeholder="Facción"
            />
          </Field>
          <Field label="De">
            <SelectMenu
              className="glass-input"
              label="De"
              value={scope}
              onChange={(value) => setFieldScope(value as FieldScope)}
              items={scopes.map((item) => ({ value: item.value, label: item.label }))}
            />
          </Field>
          {scope !== 'ROUND' && (
            <Field label="Tipo">
              <SelectMenu
                className="glass-input"
                label="Tipo"
                value={fieldType}
                onChange={(value) => setFieldType(value as FieldType)}
                items={TYPES.map((type) => ({ value: type.value, label: type.label }))}
              />
            </Field>
          )}
          {scope !== 'ROUND' && fieldType === 'CHOICE' && (
            <Field
              label="Opciones (separadas por comas)"
              error={noOptions && 'Escribe al menos una opción'}
            >
              <input
                className="glass-input"
                value={fieldOptions}
                onChange={(event) => setFieldOptions(event.target.value)}
                placeholder="Rojo, Azul, Verde"
              />
            </Field>
          )}
        </div>
        <button type="button" className="board-add-row" onClick={addField}>
          <Plus size={18} aria-hidden="true" /> Añadir dato
        </button>
      </details>

      {known && (
        <details className="board-fieldset board-extra-data">
          <summary>Nombre y forma de apuntar</summary>
          {identity}
        </details>
      )}

      <div className="tracker-actions board-editor-actions">
        <button
          type="button"
          className="glass-btn primary-btn"
          disabled={busy || !ready}
          onClick={submit}
        >
          {submitLabel}
        </button>
        {!known && (
          <button type="button" className="glass-btn" onClick={() => void leave()}>
            Cancelar
          </button>
        )}
      </div>
    </div>
  );
}
