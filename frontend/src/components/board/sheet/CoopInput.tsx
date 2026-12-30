import { useState } from 'react';
import Field from '../../Field';
import { correctionTitle } from '../boardFormat';
import KeptDraft from './KeptDraft';
import SideFaces from './SideFaces';
import { keptEntry, useEntryDraft } from './draft';
import { notWhole, parseWhole, savedValue, sendEntry } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** Cooperativo: si el grupo ha ganado o perdido y, si se quiere, la puntuación. */
export default function CoopInput(props: EntryInputProps) {
  const { match, actions, editing, onDone, closed } = props;
  const side = match.sides[0];
  const [before] = useState(
    () => keptEntry(props)?.value as { won: boolean | null; points: string } | undefined,
  );
  const [won, setWon] = useState<boolean | null>(
    () => (before ?? savedValue(editing, side.id))?.won ?? null,
  );
  const [points, setPoints] = useState(
    () => (before ?? savedValue(editing, side.id))?.points?.toString() ?? '',
  );
  const [warned, setWarned] = useState(false);
  const total = parseWhole(points);
  const wrong = Number.isNaN(total);
  const values = [{ sideId: side.id, points: total, won: won === true, extras: null }];
  const draft = useEntryDraft(props, { won, points }, values);
  const clear = () => {
    setWon(null);
    setPoints('');
    draft.done();
  };
  if (draft.hidden) return null;
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="board-round-title">
        {editing && (!closed || onDone) ? correctionTitle(match, editing) : '¿Cómo ha ido?'}
      </p>
      <SideFaces side={side} size={44} />
      <div className="board-winner-grid">
        <button
          type="button"
          aria-pressed={won === true}
          className={`glass-btn board-winner-btn${won === true ? ' primary-btn' : ''}`}
          disabled={closed}
          onClick={() => setWon(true)}
        >
          Hemos ganado
        </button>
        <button
          type="button"
          aria-pressed={won === false}
          className={`glass-btn board-winner-btn${won === false ? ' primary-btn' : ''}`}
          disabled={closed}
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
          readOnly={closed}
          aria-invalid={(warned && wrong) || undefined}
          onChange={(event) => setPoints(event.target.value)}
        />
      </Field>
      {warned && wrong && (
        <p className="poker-note board-unbalanced" role="alert">
          {notWhole(points)}
        </p>
      )}
      {draft.notice && <KeptDraft text={draft.notice} onClear={onDone ?? clear} />}
      {!closed && (
        <div className="tracker-actions">
          <button
            type="button"
            className="glass-btn primary-btn"
            disabled={actions.busy || won === null}
            onClick={() => {
              setWarned(wrong);
              if (!wrong) void sendEntry(props, values, clear);
            }}
          >
            Guardar resultado
          </button>
        </div>
      )}
    </section>
  );
}
