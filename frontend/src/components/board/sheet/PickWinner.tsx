import { useEffect, useRef } from 'react';
import type { SheetPartProps } from './sheetTypes';
import SideFaces from './SideFaces';

/** Quién gana, tocando su cara: para desempatar o cuando alguien gana sin que lo diga el marcador. */
export default function PickWinner({
  match,
  label,
  actions,
  title,
  among,
  onDone,
}: SheetPartProps & { title: string; among: number[]; onDone: () => void }) {
  // Con el resultado puesto sale debajo de él: se trae a la vista.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'center' });
  }, []);
  return (
    <section ref={ref} className="board-input" aria-label={title}>
      <p className="board-round-title">{title}</p>
      <div className="board-winner-grid">
        {match.sides
          .filter((side) => among.includes(side.id))
          .map((side) => (
            <button
              key={side.id}
              type="button"
              className="glass-btn board-winner-btn"
              disabled={actions.busy}
              onClick={async () => {
                if (await actions.settle(side.id)) onDone();
              }}
            >
              <SideFaces side={side} size={52} />
              <span>{label(side)}</span>
            </button>
          ))}
      </div>
      <button type="button" className="glass-btn" onClick={onDone}>
        Cancelar
      </button>
    </section>
  );
}
