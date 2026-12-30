import type { ReactNode } from 'react';
import type { BoardMatch } from '../../services/endpoints/board';
import BackToTable from './BackToTable';
import GameArt from './GameArt';
import { formatDay } from './boardFormat';

/** Cabecera de una partida: el dibujo del juego, su nombre y qué partida es. */
export default function GameHeader({
  match,
  note,
  back = false,
  children,
}: {
  match: BoardMatch;
  /** Lo que va delante del día, si hace falta. */
  note?: string;
  /** Con la flecha de volver a la mesa; quien mira sin cuenta no tiene a dónde. */
  back?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="board-game-head">
      {back && <BackToTable />}
      <GameArt name={match.gameName} size={60} />
      <div>
        <h1 className="m-0 poster-title">{match.gameName}</h1>
        <p>
          {note ? `${note} · ` : ''}
          Partida {match.number}
          {match.playedOn && ` · ${formatDay(match.playedOn).split(', ').pop()}`}
          {match.tournamentRound ? ` · ronda ${match.tournamentRound} del torneo` : ''}
        </p>
      </div>
      {children && <nav aria-label="Ir a">{children}</nav>}
    </header>
  );
}
