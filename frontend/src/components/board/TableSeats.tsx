import { Minus, Plus, Shuffle, UserPlus } from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { RosterAvatar } from '../RosterFaces';

/** Al cambiar quién se sienta o de qué lado, cada cara va de su sitio al nuevo en vez de saltar. */
function useSeatMoves<T extends HTMLElement>(order: string) {
  const root = useRef<T>(null);
  const seen = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? true;
    const now = new Map<string, DOMRect>();
    const base = root.current?.getBoundingClientRect();
    root.current?.querySelectorAll<HTMLElement>('[data-seat]').forEach((seat) => {
      const at = seat.getBoundingClientRect();
      // Respecto a la mesa: que la página se desplace no es moverse.
      const place = new DOMRect(at.x - base!.x, at.y - base!.y);
      const before = seen.current.get(seat.dataset.seat!);
      now.set(seat.dataset.seat!, place);
      if (calm || !before || (before.x === place.x && before.y === place.y)) return;
      seat.animate?.(
        [{ transform: `translate(${before.x - place.x}px, ${before.y - place.y}px)` }, {}],
        { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    });
    seen.current = now;
  }, [order]);
  return root;
}

interface Seated {
  players: number[];
  names: Map<number, string>;
  /** Abre la hoja de quién juega. */
  onOpen: () => void;
}

/** El sitio libre: añade a alguien. */
const FreeSeat = ({ onOpen }: { onOpen: () => void }) => (
  <button
    type="button"
    className="board-seat is-free"
    aria-haspopup="dialog"
    aria-label="Añadir jugadores"
    onClick={onOpen}
  >
    <span className="board-seat-plus">
      <UserPlus size={24} aria-hidden="true" />
    </span>
    <span>Añadir</span>
  </button>
);

/** Quién está sentado a la mesa y un sitio libre para añadir a más. */
export default function TableSeats({
  players,
  names,
  onOpen,
  free,
}: Seated & {
  /** Con la mesa a medias, el sitio libre es el botón grande de debajo. */
  free: boolean;
}) {
  const list = useSeatMoves<HTMLUListElement>(players.join(','));
  return (
    <ul ref={list} className="board-seats" aria-label="En la mesa">
      {players.map((id) => (
        <li key={id} data-seat={id}>
          <button
            type="button"
            className="board-seat"
            aria-haspopup="dialog"
            aria-label={`${names.get(id) ?? '?'}: cambiar quién juega`}
            onClick={onOpen}
          >
            <RosterAvatar playerId={id} name={names.get(id) ?? '?'} size={56} />
            <span>{names.get(id)}</span>
          </button>
        </li>
      ))}
      {free && (
        <li>
          <FreeSeat onOpen={onOpen} />
        </li>
      )}
    </ul>
  );
}

/** Los equipos, cada uno a un lado de la mesa: tocar una cara la pasa al siguiente. */
export function TeamSeats({
  players,
  names,
  onOpen,
  teamOf,
  count,
  max,
  noun,
  title,
  onCount,
  onMove,
  onShuffle,
}: Omit<Seated, 'onOpen'> & {
  /** Sin él, la gente ya no cambia: solo de qué lado está cada uno. */
  onOpen?: () => void;
  teamOf: (id: number) => number;
  count: number;
  max?: number;
  /** «equipo» o «bando». */
  noun: string;
  /** El nombre de cada equipo, que se puede escribir ahí mismo. */
  title: (team: number) => ReactNode;
  onCount?: (count: number) => void;
  onMove: (id: number, team: number) => void;
  onShuffle?: () => void;
}) {
  const list = useSeatMoves<HTMLDivElement>(players.map((id) => `${id}-${teamOf(id)}`).join(','));
  return (
    <>
      <div ref={list} className="board-sides" data-count={count}>
        {Array.from({ length: count }, (_, team) => (
          <section
            key={team}
            className={`board-side team-${team}`}
            aria-label={`${noun} ${team + 1}`}
          >
            {title(team)}
            <ul>
              {players
                .filter((id) => teamOf(id) === team)
                .map((id) => (
                  <li key={id} data-seat={id}>
                    <button
                      type="button"
                      className="board-seat"
                      aria-label={`${names.get(id) ?? '?'}: pasar al ${noun} ${((team + 1) % count) + 1}`}
                      onClick={() => onMove(id, (team + 1) % count)}
                    >
                      <RosterAvatar playerId={id} name={names.get(id) ?? '?'} size={44} />
                      <span>{names.get(id)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
      {onOpen && onCount && onShuffle && (
        <div className="board-sides-tools">
          <button
            type="button"
            className="board-tool is-icon"
            aria-haspopup="dialog"
            aria-label="Añadir jugadores"
            title="Añadir jugadores"
            onClick={onOpen}
          >
            <UserPlus size={22} aria-hidden="true" />
          </button>
          <span className="board-count" role="group" aria-label={`Cuántos ${noun}s`}>
            <button
              type="button"
              aria-label={`Un ${noun} menos`}
              disabled={count <= 2}
              onClick={() => onCount(count - 1)}
            >
              <Minus size={18} aria-hidden="true" />
            </button>
            <output>
              {count} {noun}s
            </output>
            <button
              type="button"
              aria-label={`Un ${noun} más`}
              disabled={count >= (max ?? count)}
              onClick={() => onCount(count + 1)}
            >
              <Plus size={18} aria-hidden="true" />
            </button>
          </span>
          <button
            type="button"
            className="board-tool is-icon"
            aria-label="Al azar"
            title="Al azar"
            onClick={onShuffle}
          >
            <Shuffle size={20} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
