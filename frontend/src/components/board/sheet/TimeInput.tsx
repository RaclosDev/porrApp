import { useState } from 'react';
import { correctionTitle } from '../boardFormat';
import EntryButtons from './EntryButtons';
import SideFaces from './SideFaces';
import WrongCell from './WrongCell';
import { savedValue, sendEntry } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** Minutos o segundos escritos a mano: vacío es cero y lo que no son solo cifras («1,5», «1:30»), NaN. */
const amount = (text: string) => (/^\d*$/.test(text.trim()) ? Number(text) : NaN);

/** Tiempo: minutos y segundos de cada uno, que se guardan en segundos; gana el más rápido. */
export default function TimeInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone } = props;
  const [times, setTimes] = useState<Record<number, { m: string; s: string }>>(() =>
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
    return amount(own.m) * 60 + amount(own.s);
  };
  // Lo que no se entiende se avisa y no se guarda nada parecido a lo escrito.
  const wrong = Object.values(times)
    .flatMap((own) => [own.m, own.s])
    .find((text) => Number.isNaN(amount(text)));
  const complete = match.sides.every((side) => (seconds(side.id) ?? 0) > 0);
  const setTime = (sideId: number, part: 'm' | 's', text: string) =>
    setTimes((current) => ({
      ...current,
      [sideId]: { ...(current[sideId] ?? { m: '', s: '' }), [part]: text },
    }));
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="field-label">
        {editing ? correctionTitle(match, editing) : 'Tiempo de cada uno'}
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
                    onChange={(event) => setTime(side.id, part, event.target.value)}
                  />
                  <span>{part === 'm' ? 'min' : 's'}</span>
                </label>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <WrongCell text={wrong} />
      <EntryButtons
        saveLabel="Guardar resultado"
        editing={!!editing}
        disabled={actions.busy || !complete}
        onSave={() =>
          void sendEntry(
            props,
            match.sides.map((side) => ({
              sideId: side.id,
              points: seconds(side.id),
              won: false,
              extras: null,
            })),
            () => setTimes({}),
          )
        }
        onCancel={onDone}
      />
    </section>
  );
}
