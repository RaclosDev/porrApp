import { useState } from 'react';
import SideFaces from './SideFaces';
import { sendEntry } from './entryValues';
import { othersBusy, type EntryInputProps } from './sheetTypes';

/** Orden de caída: un toque en quien cae; los que siguen suman uno. */
export default function FallInput(props: EntryInputProps) {
  const { match, label, actions } = props;
  const stateOf = (id: number) => match.state.sides.find((side) => side.sideId === id);
  const eliminated = (id: number) => !!stateOf(id)?.eliminated;
  // Los tocados que aún no salen caídos en la hoja; el siguiente toque ya cuenta con ellos.
  const [falling, setFalling] = useState<number[]>([]);
  if (falling.some(eliminated)) setFalling(falling.filter((id) => !eliminated(id)));
  const out = (id: number) => eliminated(id) || falling.includes(id);
  const alive = match.sides.filter((side) => !out(side.id));
  // Se deshace desde la lista de caídas: un aviso flotante taparía a quien cae después.
  const fall = async (fallen: number) => {
    setFalling((current) => [...current, fallen]);
    const ok = await sendEntry(
      props,
      match.sides.map((side) => ({
        sideId: side.id,
        points: alive.includes(side) && side.id !== fallen ? 1 : 0,
        won: false,
        extras: null,
      })),
    );
    if (!ok) setFalling((current) => current.filter((id) => id !== fallen));
  };
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="board-round-title">¿Quién cae?</p>
      <div className="board-winner-grid">
        {/* Quien cae se queda en su sitio, apagado: si los demás se corrieran, el siguiente toque daría en otro. */}
        {match.sides.map((side) => (
          <button
            key={side.id}
            type="button"
            className="glass-btn board-winner-btn"
            aria-label={label(side)}
            aria-describedby={`fall-${side.id}`}
            disabled={othersBusy(actions) || out(side.id) || alive.length < 2}
            onClick={() => void fall(side.id)}
          >
            <SideFaces side={side} size={52} />
            <span>{label(side)}</span>
            <span id={`fall-${side.id}`} className="board-score-sub">
              {eliminated(side.id)
                ? `${stateOf(side.id)?.placement}.º puesto`
                : falling.includes(side.id)
                  ? 'Fuera'
                  : 'En pie'}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
