import { useState } from 'react';
import Field from '../../Field';
import { correctionTitle } from '../boardFormat';
import { parseWhole, savedValue, sendEntry } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** Cooperativo: si el grupo ha ganado o perdido y, si se quiere, la puntuación. */
export default function CoopInput(props: EntryInputProps) {
  const { match, actions, editing } = props;
  const side = match.sides[0];
  const [won, setWon] = useState<boolean | null>(null);
  const [points, setPoints] = useState(
    () => savedValue(editing, side.id)?.points?.toString() ?? '',
  );
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="field-label">{editing ? correctionTitle(match, editing) : '¿Cómo ha ido?'}</p>
      <div className="board-winner-grid">
        <button
          type="button"
          aria-pressed={won === true}
          className={`glass-btn board-winner-btn${won === true ? ' is-on' : ''}`}
          onClick={() => setWon(true)}
        >
          Hemos ganado
        </button>
        <button
          type="button"
          aria-pressed={won === false}
          className={`glass-btn board-winner-btn${won === false ? ' is-on' : ''}`}
          onClick={() => setWon(false)}
        >
          Hemos perdido
        </button>
      </div>
      <Field label="Puntuación o nivel" optional>
        <input
          className="glass-input"
          inputMode="numeric"
          value={points}
          onChange={(event) => setPoints(event.target.value)}
        />
      </Field>
      <button
        type="button"
        className="glass-btn primary-btn"
        disabled={actions.busy || won === null}
        onClick={() =>
          void sendEntry(
            props,
            [{ sideId: side.id, points: parseWhole(points), won: won === true, extras: null }],
            () => {
              setWon(null);
              setPoints('');
            },
          )
        }
      >
        Guardar resultado
      </button>
    </section>
  );
}
