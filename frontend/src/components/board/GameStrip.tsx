import { Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { BoardGame } from '../../services/endpoints/board';
import GameArt from './GameArt';
import { chooseWithArrows, focusOnMount } from './radioKeys';

/** Los juegos de la liga como carátulas en una fila que se desliza, con la de añadir otro delante. */
export default function GameStrip({
  games,
  value,
  onChange,
  onAdd,
  focusChosen,
}: {
  games: BoardGame[];
  value: number | '' | undefined;
  onChange: (id: number) => void;
  onAdd?: () => void;
  /** Al volver del catálogo o de las reglas, el foco va al juego elegido. */
  focusChosen?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  // El elegido, siempre a la vista; solo se mueve la fila, nunca la página.
  useEffect(() => {
    const list = row.current;
    const chosen = list?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!list || !chosen) return;
    const left = chosen.offsetLeft - (list.clientWidth - chosen.offsetWidth) / 2;
    if (chosen.offsetLeft + chosen.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollTo?.({ left });
    else if (chosen.offsetLeft < list.scrollLeft) list.scrollTo?.({ left });
  }, [value]);
  const known = games.some((game) => game.id === value);
  return (
    <div ref={row} className="board-strip" role="radiogroup" aria-label="Juego">
      {onAdd && (
        <button type="button" className="board-cover is-add" aria-haspopup="dialog" onClick={onAdd}>
          <span className="board-art">
            <Plus size={26} strokeWidth={2.25} aria-hidden="true" />
          </span>
          <span>Otro juego</span>
        </button>
      )}
      {games.map((game, index) => (
        <button
          key={game.id}
          type="button"
          role="radio"
          aria-checked={game.id === value}
          aria-label={game.name}
          tabIndex={game.id === value || (!known && index === 0) ? 0 : -1}
          ref={focusChosen && game.id === value ? focusOnMount : undefined}
          className="board-cover"
          onKeyDown={chooseWithArrows}
          onClick={() => onChange(game.id)}
        >
          <GameArt name={game.name} size={64} />
          <span>{game.name}</span>
        </button>
      ))}
    </div>
  );
}
