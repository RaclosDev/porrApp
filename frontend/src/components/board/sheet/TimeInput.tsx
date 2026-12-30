import { useState } from 'react';
import { correctionTitle } from '../boardFormat';
import KeptDraft from './KeptDraft';
import EntryButtons from './EntryButtons';
import SideFaces from './SideFaces';
import WrongCell from './WrongCell';
import { keptEntry, useEntryDraft } from './draft';
import { FROM_ZERO, parseUpTo, savedValue, sendEntry } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

type Times = Record<number, { m: string; s: string }>;

/** Tiempo: minutos y segundos de cada uno, que se guardan en segundos; gana el más rápido. */
export default function TimeInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone, closed } = props;
  const [times, setTimes] = useState<Times>(
    () =>
      (keptEntry(props)?.value as Times | undefined) ??
      Object.fromEntries(
        match.sides.map((side) => {
          const saved = savedValue(editing, side.id)?.points;
          return [
            side.id,
            saved === null || saved === undefined
              ? { m: '', s: '' }
              : { m: String(Math.floor(saved / 60)), s: String(saved % 60) },
          ];
        }),
      ),
  );
  const seconds = (sideId: number) => {
    const own = times[sideId] ?? { m: '', s: '' };
    if (own.m.trim() === '' && own.s.trim() === '') return null;
    return (parseUpTo(own.m) ?? 0) * 60 + (parseUpTo(own.s) ?? 0);
  };
  // Lo que no se entiende se avisa y no se guarda nada parecido a lo escrito.
  const wrong = Object.values(times)
    .flatMap((own) => [own.m, own.s])
    .find((text) => Number.isNaN(parseUpTo(text)));
  const complete = match.sides.every((side) => (seconds(side.id) ?? 0) > 0);
  const values = match.sides.map((side) => ({
    sideId: side.id,
    points: seconds(side.id),
    won: false,
    extras: null,
  }));
  const draft = useEntryDraft(props, times, values);
  const clear = () => {
    setTimes({});
    draft.done();
  };
  const setTime = (sideId: number, part: 'm' | 's', text: string) =>
    setTimes((current) => ({
      ...current,
      [sideId]: { ...(current[sideId] ?? { m: '', s: '' }), [part]: text },
    }));
  if (draft.hidden) return null;
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="board-round-title">
        {editing && (!closed || onDone) ? correctionTitle(match, editing) : 'Tiempo de cada uno'}
      </p>
      <ul className="board-points-list">
        {match.sides.map((side) => (
          <li key={side.id}>
            <span className="board-points-name">
              <SideFaces side={side} size={32} />
              <span>{label(side)}</span>
            </span>
            <span className="board-bid-fields">
              {(['m', 's'] as const).map((part) => (
                <label key={part}>
                  <input
                    className="glass-input board-small-input"
                    inputMode="numeric"
                    aria-label={`${part === 'm' ? 'Minutos' : 'Segundos'} de ${label(side)}`}
                    value={times[side.id]?.[part] ?? ''}
                    placeholder="0"
                    readOnly={closed}
                    onChange={(event) => setTime(side.id, part, event.target.value)}
                  />
                  <span>{part === 'm' ? 'min' : 's'}</span>
                </label>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <WrongCell text={wrong} allowed={FROM_ZERO} />
      {draft.notice && <KeptDraft text={draft.notice} onClear={onDone ?? clear} />}
      {!closed && (
        <EntryButtons
          saveLabel="Guardar resultado"
          editing={!!editing}
          disabled={actions.busy || !complete}
          onSave={() => void sendEntry(props, values, clear)}
          onCancel={onDone}
        />
      )}
    </section>
  );
}
