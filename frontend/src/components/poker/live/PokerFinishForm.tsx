import { useEffect, useRef } from 'react';
import { useSlideDirection } from '../../../hooks/useSlideDirection';
import InfoTip from '../../InfoTip';
import { RosterAvatar } from '../../RosterFaces';
import { chips } from '../pokerFormat';
import type { LiveEntry } from './liveTypes';
import type { useFinalStacks } from './useFinalStacks';

interface Props {
  active: LiveEntry[];
  chipsInPlay: number;
  stacks: ReturnType<typeof useFinalStacks>;
  countChips: boolean;
  onCountChips: (count: boolean) => void;
  busy: boolean;
  onReview: () => void;
  onBack: () => void;
}

/** Primer paso del cierre: repartir a partes iguales o contando las fichas de los que siguen. */
export default function PokerFinishForm({
  active,
  chipsInPlay,
  stacks,
  countChips,
  onCountChips,
  busy,
  onReview,
  onBack,
}: Props) {
  // En el móvil el formulario de fichas queda bajo el pliegue: se lleva a la vista al abrirlo.
  const finishRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    finishRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, []);
  // «Sin contar» ↔ «Contando fichas»: el contenido entra desde el lado hacia el que se ha pasado.
  const finishSlide = useSlideDirection(countChips ? 1 : 0);
  return (
    <form
      ref={finishRef}
      className="paper-panel album-sheet poker-panel poker-form poker-finish"
      onSubmit={(event) => {
        event.preventDefault();
        if (!countChips || stacks.valid) onReview();
      }}
    >
      <h2 className="poker-title-with-tip">
        ¿Cómo repartís?
        <InfoTip label="Qué cambia si contáis las fichas">
          Sin contar, los que siguen comparten el primer puesto a partes iguales. Contando fichas,
          se ordenan de más a menos y se sugiere el reparto según las fichas (ICM).
        </InfoTip>
      </h2>
      <div className="poker-prize-mode" role="group" aria-label="Cómo repartís">
        {(
          [
            [false, 'Sin contar fichas'],
            [true, 'Contando fichas'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={label}
            type="button"
            className={countChips === value ? 'is-active' : undefined}
            aria-pressed={countChips === value}
            disabled={busy}
            onClick={() => onCountChips(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {!countChips && (
        <ul className={`poker-finish-chop ${finishSlide}`}>
          {active.map((entry) => (
            <li key={entry.playerId} className="poker-player">
              <RosterAvatar playerId={entry.playerId} name={entry.name} size={28} />
              {entry.name}
            </li>
          ))}
        </ul>
      )}
      {countChips && (
        <>
          <div className={`poker-fields poker-finish-fields ${finishSlide}`}>
            {active.map((entry) => (
              <label key={entry.playerId}>
                <span className="poker-player">
                  <RosterAvatar playerId={entry.playerId} name={entry.name} size={28} />
                  {entry.name}
                </span>
                <input
                  type="number"
                  className="glass-input"
                  inputMode="numeric"
                  placeholder="0"
                  min="0"
                  max={chipsInPlay}
                  step="1"
                  required
                  disabled={busy}
                  aria-label={`Fichas de ${entry.name}`}
                  value={stacks.shown[entry.playerId] ?? ''}
                  onChange={(event) => stacks.set(entry.playerId, event.target.value)}
                />
                {entry.playerId === stacks.autoPlayerId && (
                  <small>Calculado con las fichas restantes</small>
                )}
              </label>
            ))}
          </div>
          <div className="poker-progress poker-finish-progress" aria-hidden="true">
            <span
              style={{
                transform: `scaleX(${Math.min(1, Math.max(0, stacks.total / chipsInPlay))})`,
              }}
            />
          </div>
          <p role="status" className={stacks.valid ? 'poker-total' : 'poker-total is-off'}>
            Total: {chips(stacks.total)} / {chips(chipsInPlay)} fichas
          </p>
        </>
      )}
      <div className="poker-actions">
        <button
          type="submit"
          className="glass-btn primary-btn"
          disabled={busy || (countChips && !stacks.valid)}
        >
          Revisar premios y finalizar
        </button>
        <button type="button" className="glass-btn" disabled={busy} onClick={() => onBack()}>
          Volver a la mesa
        </button>
      </div>
    </form>
  );
}
