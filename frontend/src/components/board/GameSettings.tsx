import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import type { useBoardLeague } from '../../hooks/useBoardLeague';
import {
  deleteBoardGame,
  updateBoardGame,
  type BoardGame,
  type BoardLeague,
  type GameDraft,
} from '../../services/endpoints/board';
import { isApiError } from '../../services/apiError';
import { confirmAction } from '../../utils/confirmAction';
import GameEditor from './GameEditor';
import { alreadySaved, fieldChanges } from './gameChanges';
import { leaguePointsSummary, rulesSummary } from './boardFormat';

type Board = ReturnType<typeof useBoardLeague>;

/** Editar un juego; si otro lo ha cambiado mientras tanto, se pregunta antes de poner lo de aquí encima. */
function EditGame({
  board,
  league,
  game,
  onDone,
}: {
  board: Board;
  league: BoardLeague;
  game: BoardGame;
  onDone: () => void;
}) {
  // El que había al abrirlo: es lo que enseña el formulario.
  const [opened] = useState(game);
  const save = async (
    value: GameDraft,
    expectedVersion = opened.version,
  ): Promise<BoardLeague | null> => {
    try {
      return await updateBoardGame(league.id, game.id, { ...value, expectedVersion });
    } catch (reason) {
      if (!isApiError(reason, 409)) throw reason;
      const { data } = await board.query.refetch();
      const now = data?.games.find((item) => item.id === game.id);
      // El 409 era por otra cosa: hay un torneo de este juego en marcha.
      if (!now || now.version === expectedVersion) throw reason;
      if (alreadySaved(now, value)) return data ?? null;
      const sure = await confirmAction({
        title: 'Otro ha cambiado este juego',
        message: `Ahora está así: ${now.name}`,
        details: [
          rulesSummary(now.sheet, now.rules),
          `Puntos de liga: ${leaguePointsSummary(now.rules, now.sheet)}`,
          ...fieldChanges(opened.rules, now.rules),
        ],
        confirmLabel: 'Guardar lo mío',
        cancelLabel: 'Volver',
      });
      return sure ? save(value, now.version) : null;
    }
  };
  return (
    <GameEditor
      initial={{ name: opened.name, sheet: opened.sheet, rules: opened.rules }}
      known
      submitLabel="Guardar"
      busy={board.busy}
      onSubmit={(value) =>
        void board.change(() => save(value), 'No se pudo guardar').then((next) => next && onDone())
      }
      onCancel={onDone}
    />
  );
}

/** Las reglas de un juego de la liga y, para quien administra, borrarlo. */
export default function GameSettings({
  board,
  league,
  game,
  onDone,
}: {
  board: Board;
  league: BoardLeague;
  game: BoardGame;
  onDone: () => void;
}) {
  const removeSent = useRef(false);
  const [removing, setRemoving] = useState(false);
  // Otro lo ha borrado con el editor abierto: se dice, porque lo escrito se va con él.
  const gone = !removing && !league.games.some((item) => item.id === game.id);
  useEffect(() => {
    if (!gone) return;
    toast.error('Este juego ya no existe: lo han borrado');
    onDone();
  }, [gone, onDone]);

  const remove = async () => {
    const confirmed = await confirmAction({
      title: `¿Borrar ${game.name}?`,
      message:
        game.played === 1
          ? 'Se borra también su partida y deja de contar en el ranking.'
          : game.played > 0
            ? `Se borran también sus ${game.played} partidas y dejan de contar en el ranking.`
            : 'No tiene partidas.',
      confirmLabel: 'Borrar juego',
    });
    if (!confirmed || removeSent.current) return;
    // Se lleva sus partidas y recalcula el ranking: se espera al servidor en vez de fingir el resultado.
    removeSent.current = true;
    setRemoving(true);
    const next = await board.change(() => deleteBoardGame(league.id, game.id), 'No se pudo borrar');
    removeSent.current = false;
    if (next) onDone();
    else setRemoving(false);
  };

  return (
    <div className="panel-in" aria-busy={removing || undefined}>
      {game.played > 0 && (
        <p className="poker-note">Lo que cambies vale para las partidas nuevas.</p>
      )}
      <EditGame board={board} league={league} game={game} onDone={onDone} />
      {league.admin && (
        <button
          type="button"
          className="board-quiet-danger"
          disabled={board.busy}
          onClick={() => void remove()}
        >
          {removing ? 'Eliminando…' : 'Borrar juego'}
        </button>
      )}
    </div>
  );
}
