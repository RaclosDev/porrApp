import { Minus, Plus } from 'lucide-react';
import type { BoardMatch } from '../../../services/endpoints/board';
import { roundFieldsOf, type useCounters } from './entryValues';

/** Los contadores (chinchones, órdagos…) no puntúan: van plegados salvo que ya haya alguno. */
export function CountersToggle({
  match,
  open,
  onToggle,
}: {
  match: BoardMatch;
  open: boolean;
  onToggle: () => void;
}) {
  const fields = roundFieldsOf(match);
  if (fields.length === 0) return null;
  return (
    <button type="button" className="board-extras-toggle" aria-expanded={open} onClick={onToggle}>
      {open ? <Minus size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
      {fields.map((field) => field.label).join(', ')}
    </button>
  );
}

interface Props {
  match: BoardMatch;
  sideId: number;
  sideName: string;
  counters: ReturnType<typeof useCounters>;
  disabled?: boolean;
}

/** Los contadores de un lado en esta ronda, con − y +. */
export default function RoundCounters({ match, sideId, sideName, counters, disabled }: Props) {
  const fields = roundFieldsOf(match);
  if (fields.length === 0) return null;
  return (
    <span className="board-counters">
      {fields.map((field) => {
        const amount = counters.of(sideId)?.[field.key] ?? 0;
        return (
          <span key={field.key} className="board-counter">
            <button
              type="button"
              disabled={disabled}
              aria-label={`Quitar ${field.label} a ${sideName}`}
              onClick={() => counters.add(sideId, field.key, -1)}
            >
              −
            </button>
            <span>
              {field.label} {amount > 0 ? amount : ''}
            </span>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Sumar ${field.label} a ${sideName}`}
              onClick={() => counters.add(sideId, field.key, 1)}
            >
              +
            </button>
          </span>
        );
      })}
    </span>
  );
}
