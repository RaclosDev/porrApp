import { ArrowDown, ArrowUp, Undo2 } from 'lucide-react';
import type { PokerSession } from '../../services/endpoints/poker';
import { RosterAvatar } from '../RosterFaces';
import { withEliminations } from './pokerOptimistic';
import type { PokerEditCommand } from './PokerEditMode';

/** Orden de caída de los eliminados: el primero de la lista fue el primero en caer. */
export default function PokerEditOrder({
  session,
  busy,
  edit,
}: {
  session: PokerSession;
  busy: boolean;
  edit: PokerEditCommand;
}) {
  const order = session.eliminations;
  if (order.length === 0) return null;
  const name = (id: number) => session.entries.find((entry) => entry.playerId === id)?.name ?? '';
  const save = (next: number[]) =>
    edit('SET_ELIMINATIONS', undefined, { order: next }, withEliminations(session.id, next));
  const move = (index: number, to: number) => {
    const next = [...order];
    [next[index], next[to]] = [next[to], next[index]];
    return save(next);
  };
  return (
    <fieldset className="poker-edit-order">
      <legend>Orden de caída</legend>
      <ol>
        {order.map((id, index) => (
          <li key={id}>
            <span className="poker-edit-place" aria-hidden="true">
              {index + 1}
            </span>
            <RosterAvatar playerId={id} name={name(id)} size={32} />
            <span className="poker-late-name">{name(id)}</span>
            <button
              type="button"
              className="glass-btn"
              aria-label={`Subir a ${name(id)} (cae antes)`}
              disabled={busy || index === 0}
              onClick={() => void move(index, index - 1)}
            >
              <ArrowUp size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="glass-btn"
              aria-label={`Bajar a ${name(id)} (cae después)`}
              disabled={busy || index === order.length - 1}
              onClick={() => void move(index, index + 1)}
            >
              <ArrowDown size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="glass-btn"
              aria-label={`Devolver a ${name(id)} a la mesa`}
              disabled={busy}
              onClick={() => void save(order.filter((other) => other !== id))}
            >
              <Undo2 size={16} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
    </fieldset>
  );
}
