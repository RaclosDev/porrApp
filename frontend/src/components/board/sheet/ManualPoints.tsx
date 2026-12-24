import { useState } from 'react';
import SideFaces from './SideFaces';
import WrongCell from './WrongCell';
import { confirmMissing, parseUpTo } from './entryValues';
import type { SheetPartProps } from './sheetTypes';

/** El tope del servidor. */
const MAX_MANUAL_POINTS = 100;

/** En los juegos que reparten los puntos de liga a mano: cuántos se lleva cada lado, y se termina. */
export default function ManualPoints({ match, label, actions }: SheetPartProps) {
  const [given, setGiven] = useState<Record<number, string>>(() =>
    // Reabierta, los que ya se repartieron.
    Object.fromEntries(match.sides.map((side) => [side.id, side.leaguePoints?.toString() ?? ''])),
  );
  const parsed = (sideId: number) => parseUpTo(given[sideId], MAX_MANUAL_POINTS);
  const wrong = match.sides.find((side) => Number.isNaN(parsed(side.id)));
  return (
    <section className="board-input board-manual" aria-label="Puntos de liga">
      <p className="field-label">Puntos de liga de esta partida</p>
      <ul className="board-points-list">
        {match.sides.map((side) => (
          <li key={side.id}>
            <span className="board-points-name">
              <SideFaces side={side} size={32} />
              <span>{label(side)}</span>
            </span>
            <input
              className="glass-input board-points-input"
              inputMode="numeric"
              aria-label={`Puntos de liga de ${label(side)}`}
              value={given[side.id] ?? ''}
              placeholder="0"
              onChange={(event) =>
                setGiven((current) => ({
                  ...current,
                  [side.id]: event.target.value,
                }))
              }
            />
          </li>
        ))}
      </ul>
      <WrongCell
        text={wrong && given[wrong.id]}
        allowed={`un número entero de 0 a ${MAX_MANUAL_POINTS}`}
      />
      <button
        type="button"
        className="glass-btn primary-btn"
        disabled={actions.busy || !!wrong}
        onClick={async () => {
          // Alguno en blanco es un cero; todos, un reparto que se ha olvidado.
          const blank = match.sides.every((side) => parsed(side.id) === null);
          if (blank && !(await confirmMissing(match.sides.map(label)))) return;
          actions.finish(
            Object.fromEntries(match.sides.map((side) => [side.id, parsed(side.id) ?? 0])),
          );
        }}
      >
        Repartir y terminar
      </button>
    </section>
  );
}
