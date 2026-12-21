import { useState } from 'react';
import SideFaces from './SideFaces';
import type { SheetPartProps } from './sheetTypes';

/** En los juegos que reparten los puntos de liga a mano: cuántos se lleva cada lado, y se termina. */
export default function ManualPoints({ match, label, actions }: SheetPartProps) {
  const [given, setGiven] = useState<Record<number, string>>({});
  return (
    <section className="board-input board-manual" aria-label="Puntos de liga">
      <p className="field-label">Puntos de liga de esta partida</p>
      <ul className="board-points-list">
        {match.sides.map((side) => (
          <li key={side.id}>
            <span className="board-points-name">
              <SideFaces side={side} size={32} />
              {label(side)}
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
                  [side.id]: event.target.value.replace(/\D/g, '').slice(0, 3),
                }))
              }
            />
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="glass-btn primary-btn"
        disabled={actions.busy}
        onClick={() =>
          actions.finish(
            Object.fromEntries(match.sides.map((side) => [side.id, Number(given[side.id] || 0)])),
          )
        }
      >
        Repartir y terminar
      </button>
    </section>
  );
}
