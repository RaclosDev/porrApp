import { Check, Plus, UserPlus } from 'lucide-react';
import type { useNameQueue } from '../../hooks/useNameQueue';
import type { BoardLeague } from '../../services/endpoints/board';
import { RosterAvatar } from '../RosterFaces';
import SheetDialog from '../SheetDialog';

/** Quién se sienta a la mesa: las caras de la liga, a un toque, y una casilla para alguien nuevo. */
export default function PlayersSheet({
  league,
  selected,
  from,
  newcomer,
  busy,
  onToggle,
  onClear,
  onClose,
}: {
  league: BoardLeague;
  selected: number[];
  /** De dónde salen los que ya vienen marcados. */
  from?: string | null;
  newcomer: ReturnType<typeof useNameQueue>;
  busy: boolean;
  onToggle: (id: number) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  return (
    <SheetDialog
      title="¿Quién juega?"
      subtitle={from ?? undefined}
      className="board-people-sheet"
      onClose={() => {
        // Lo que quedara a medio escribir no se añade al cerrar sin más.
        newcomer.write('');
        onClose();
      }}
    >
      <form
        className="board-newcomer"
        onSubmit={(event) => {
          event.preventDefault();
          void newcomer.submit();
        }}
      >
        <UserPlus size={20} aria-hidden="true" />
        <input
          value={newcomer.name}
          maxLength={40}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => newcomer.write(event.target.value)}
          placeholder="Alguien nuevo"
          aria-label="Nombre de alguien nuevo"
        />
        <button
          type="submit"
          aria-label="Añadir"
          disabled={(busy && !newcomer.pending) || !newcomer.name.trim()}
        >
          <Plus size={20} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </form>
      <div className="sheet-dialog-body">
        <div className="board-people-grid" role="group" aria-label="Jugadores">
          {league.players.map((player) => {
            const on = selected.includes(player.id);
            return (
              <button
                key={player.id}
                type="button"
                aria-pressed={on}
                aria-label={player.name}
                className="board-person"
                onClick={() => onToggle(player.id)}
              >
                <span className="board-person-face">
                  <RosterAvatar playerId={player.id} name={player.name} size={60} />
                  {on && (
                    <span className="board-person-check">
                      <Check size={14} strokeWidth={3.5} aria-hidden="true" />
                    </span>
                  )}
                </span>
                <span>{player.name}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="board-people-foot">
        <button
          type="button"
          className="glass-btn"
          disabled={selected.length === 0}
          onClick={onClear}
        >
          Vaciar
        </button>
        <button
          type="button"
          className="glass-btn primary-btn"
          onClick={async () => {
            // Un nombre escrito sin pulsar «Añadir» también juega; si falla, sigue aquí para verlo.
            if (await newcomer.submit()) onClose();
          }}
        >
          {selected.length > 0 ? `Listo · ${selected.length}` : 'Listo'}
        </button>
      </div>
    </SheetDialog>
  );
}
