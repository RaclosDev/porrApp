import type { BlindLevel, PokerSettings } from '../../../services/endpoints/poker';
import { playLevelNumber } from '../pokerFormat';
import ExtraFields from './ExtraFields';
import NumberField from './NumberField';
import {
  editedLevel,
  MAX_LEVELS,
  structureText,
  withExtra,
  withNewLevel,
  withoutLevel,
} from './settingsDraft';

interface Props {
  draft: PokerSettings;
  onChange: (update: (previous: PokerSettings) => PokerSettings) => void;
  anteEnabled: boolean;
  onAnteEnabled: (enabled: boolean) => void;
  levelsOpen: boolean;
  onLevelsOpen: (open: boolean) => void;
}

/** Segundo paso: ante, recompras, add-on y niveles de ciegas. */
export default function BlindsStep({
  draft,
  onChange,
  anteEnabled,
  onAnteEnabled,
  levelsOpen,
  onLevelsOpen,
}: Props) {
  const updateLevels = (update: (level: BlindLevel, index: number) => BlindLevel) =>
    onChange((previous) => ({ ...previous, levels: previous.levels.map(update) }));
  const updateLevel = (index: number, changes: Partial<BlindLevel>) =>
    updateLevels((level, i) => (i === index ? editedLevel(level, changes) : level));
  const appendLevel = (breakLevel: boolean) =>
    onChange((previous) => withNewLevel(previous, breakLevel, anteEnabled));
  const toggleAnte = (enabled: boolean) => {
    onAnteEnabled(enabled);
    if (enabled)
      updateLevels((level) => ({ ...level, ante: level.big > 0 ? level.ante || level.big : 0 }));
  };
  return (
    <div className="poker-detail-content">
      <section
        role="group"
        aria-label="Ante"
        className={anteEnabled ? 'poker-extra is-on' : 'poker-extra'}
      >
        <label className="poker-extra-head">
          <span>
            <span className="poker-extra-title">Ante</span>
            <span className="poker-note">
              {anteEnabled
                ? 'Cada nivel lleva su ante; ajústalo en los niveles.'
                : 'Todos ponen fichas en cada mano, además de las ciegas.'}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="poker-switch"
            aria-label="Activar ante"
            checked={anteEnabled}
            onChange={(event) => toggleAnte(event.target.checked)}
          />
        </label>
      </section>
      <ExtraFields
        label="Recompras"
        extra={draft.rebuy}
        settings={draft}
        multiple
        onChange={(rebuy) => onChange((previous) => withExtra(previous, 'rebuy', rebuy))}
      />
      <ExtraFields
        label="Add-on"
        extra={draft.addOn}
        settings={draft}
        onChange={(addOn) => onChange((previous) => withExtra(previous, 'addOn', addOn))}
      />
      <details
        className="poker-details"
        open={levelsOpen}
        onToggle={(event) => onLevelsOpen(event.currentTarget.open)}
      >
        <summary>
          Niveles de ciegas
          <span className="poker-note">{structureText(draft)}</span>
        </summary>
        <div className="poker-level-list">
          {draft.levels.map((_, index) => (
            <LevelRow
              key={index}
              levels={draft.levels}
              index={index}
              anteEnabled={anteEnabled}
              onChange={(changes) => updateLevel(index, changes)}
              onRemove={() => onChange((previous) => withoutLevel(previous, index))}
            />
          ))}
        </div>
        <div className="poker-actions">
          <button
            type="button"
            className="glass-btn"
            disabled={draft.levels.length >= MAX_LEVELS}
            onClick={() => appendLevel(false)}
          >
            Añadir nivel
          </button>
          <button
            type="button"
            className="glass-btn"
            disabled={draft.levels.length >= MAX_LEVELS}
            onClick={() => appendLevel(true)}
          >
            Añadir descanso
          </button>
        </div>
      </details>
    </div>
  );
}

function LevelRow({
  levels,
  index,
  anteEnabled,
  onChange,
  onRemove,
}: {
  levels: BlindLevel[];
  index: number;
  anteEnabled: boolean;
  onChange: (changes: Partial<BlindLevel>) => void;
  onRemove: () => void;
}) {
  const level = levels[index];
  const rest = level.big === 0 && level.small === 0;
  // Los descansos no cuentan como nivel: tras el 2 y el descanso viene el 3.
  const number = playLevelNumber(levels, index);
  const name = rest
    ? number > 0
      ? `Descanso tras el nivel ${number}`
      : 'Descanso'
    : `nivel ${number}`;
  return (
    <div
      role="group"
      aria-label={rest ? name : `Ciegas · ${name}`}
      className={rest ? 'poker-level is-break' : 'poker-level'}
    >
      <p className="poker-level-name">
        <span aria-hidden={rest || undefined}>{rest ? '‖' : number}</span>
        {rest ? 'Descanso' : 'Ciegas'}
      </p>
      <div className="poker-fields poker-level-fields">
        {!rest && (
          <>
            <NumberField
              label="Pequeña"
              min={1}
              value={level.small}
              onChange={(small) => onChange({ small })}
            />
            <NumberField
              label="Grande"
              min={1}
              value={level.big}
              onChange={(big) => onChange({ big })}
            />
            {anteEnabled && (
              <NumberField
                label="Ante"
                value={level.ante}
                onChange={(ante) => onChange({ ante })}
              />
            )}
          </>
        )}
        <NumberField
          label="Minutos"
          min={1}
          max={120}
          value={level.minutes}
          onChange={(minutes) => onChange({ minutes })}
        />
      </div>
      <button
        type="button"
        className="glass-btn poker-level-remove"
        disabled={levels.length <= 1}
        onClick={onRemove}
        aria-label={`Quitar ${rest ? name.toLowerCase() : name}`}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
