import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { useBoardLeague } from '../../hooks/useBoardLeague';
import { useNameQueue } from '../../hooks/useNameQueue';
import { isApiError } from '../../services/apiError';
import {
  addBoardPlayer,
  startTournament,
  type BoardLeague,
  type TournamentFormat,
} from '../../services/endpoints/board';
import { RosterAvatar } from '../RosterFaces';
import GameArt from './GameArt';
import { forgetSetup, readSetup, useKeepSetup } from './keptSetup';
import { chooseWithArrows } from './radioKeys';

const FORMATS: { value: TournamentFormat; label: string; hint: string }[] = [
  { value: 'SWISS', label: 'Suizo', hint: 'Cada ronda, contra alguien de tu nivel.' },
  { value: 'LEAGUE', label: 'Liguilla', hint: 'Todos contra todos.' },
  { value: 'KNOCKOUT', label: 'Eliminatoria', hint: 'Quien pierde, fuera.' },
];

/** Lo elegido, que se conserva si se sale sin empezarlo. */
interface Setup {
  format: TournamentFormat;
  gameId: number | '';
  players: number[];
}

/** Empezar un torneo hoy: juego, formato y quién juega, como una partida nueva. */
export default function NewTournament({
  board,
  league,
}: {
  board: ReturnType<typeof useBoardLeague>;
  league: BoardLeague;
}) {
  const navigate = useNavigate();
  const [kept] = useState(() => readSetup<Setup>('boardtournament', league.id));
  const [format, setFormat] = useState<TournamentFormat>(kept?.format ?? 'SWISS');
  const [chosenGame, setGameId] = useState<number | ''>(kept?.gameId ?? '');
  const [chosen, setPlayers] = useState<number[]>(kept?.players ?? []);
  const games = league.games.filter((game) => game.sheet !== 'COOP');
  // Lo elegido puede haberse borrado mientras tanto; con un solo juego no hay nada que elegir.
  const gameId = games.some((game) => game.id === chosenGame)
    ? chosenGame
    : games.length === 1
      ? games[0].id
      : '';
  const players = chosen.filter((id) => league.players.some((player) => player.id === id));
  const touched = format !== 'SWISS' || chosenGame !== '' || players.length > 0;
  useKeepSetup(
    'boardtournament',
    league.id,
    touched && !league.tonight?.format ? { format, gameId, players } : null,
  );
  const newcomer = useNameQueue(async (name) => {
    const called = (player: BoardLeague['players'][number]) =>
      player.name.toLowerCase() === name.toLowerCase();
    // Escribir a quien ya está en la liga es elegirlo.
    const known =
      league.players.find(called) ??
      (
        await board.change(() => addBoardPlayer(league.id, name), 'No se pudo añadir')
      )?.players.find(called);
    if (!known) return false;
    setPlayers((current) => (current.includes(known.id) ? current : [...current, known.id]));
    return true;
  });

  const start = async () => {
    const created = await board.run(
      () =>
        startTournament(league.id, { format, gameId: Number(gameId), playerIds: players }).catch(
          async (reason: unknown) => {
            if (!isApiError(reason, 409)) throw reason;
            // Otro lo ha empezado a la vez: se va al suyo.
            const tonight = (await board.query.refetch()).data?.tonight;
            if (!tonight?.format) throw reason;
            return { nightId: tonight.id };
          },
        ),
      'No se pudo empezar el torneo',
    );
    if (!created) return;
    forgetSetup('boardtournament', league.id);
    navigate(`/torneo?n=${created.nightId}`, { replace: true });
    void board.refresh();
  };

  if (league.tonight?.format)
    return (
      <section className="paper-panel album-sheet poker-panel">
        <h2>Hoy ya hay torneo</h2>
        <p className="poker-note">Solo cabe uno al día.</p>
        <Link className="glass-btn primary-btn" to={`/torneo?n=${league.tonight.id}`}>
          Ver el torneo
        </Link>
      </section>
    );

  if (games.length === 0)
    return (
      <section className="paper-panel album-sheet poker-panel">
        <h2>¿A qué jugáis?</h2>
        <p className="poker-note">
          {league.games.length === 0
            ? 'La liga aún no tiene juegos.'
            : 'Hace falta un juego que no sea cooperativo.'}
        </p>
        <Link className="glass-btn primary-btn" to="/partida" replace>
          Añadir juego
        </Link>
      </section>
    );

  return (
    <div className="board-new">
      <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-cup-game">
        <h2 id="board-cup-game">¿A qué jugáis?</h2>
        <div className="board-game-tiles" role="radiogroup" aria-label="Juego">
          {games.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={item.id === gameId}
              tabIndex={item.id === (gameId || games[0].id) ? 0 : -1}
              onKeyDown={chooseWithArrows}
              aria-label={item.name}
              className={`board-game-tile${item.id === gameId ? ' is-on' : ''}`}
              onClick={() => setGameId(item.id)}
            >
              <GameArt name={item.name} size={56} />
              <strong>{item.name}</strong>
            </button>
          ))}
        </div>
      </section>
      <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-cup-format">
        <h2 id="board-cup-format">¿Cómo se juega?</h2>
        <div className="board-chips board-format-chips" role="radiogroup" aria-label="Formato">
          {FORMATS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={format === item.value}
              tabIndex={format === item.value ? 0 : -1}
              onKeyDown={chooseWithArrows}
              className={`board-chip${format === item.value ? ' is-on' : ''}`}
              onClick={() => setFormat(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="poker-note">{FORMATS.find((item) => item.value === format)?.hint}</p>
      </section>
      <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-cup-players">
        <h2 id="board-cup-players">¿Quién juega?</h2>
        <div className="board-face-grid" role="group" aria-label="Jugadores">
          {league.players.map((player) => (
            <button
              key={player.id}
              type="button"
              aria-pressed={players.includes(player.id)}
              aria-label={player.name}
              className={`board-face-toggle${players.includes(player.id) ? ' is-on' : ''}`}
              onClick={() =>
                setPlayers((current) =>
                  current.includes(player.id)
                    ? current.filter((id) => id !== player.id)
                    : [...current, player.id],
                )
              }
            >
              <RosterAvatar playerId={player.id} name={player.name} size={48} />
              <span>{player.name}</span>
            </button>
          ))}
        </div>
        <form
          className="board-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void newcomer.submit();
          }}
        >
          <input
            className="glass-input"
            value={newcomer.name}
            maxLength={40}
            onChange={(event) => newcomer.write(event.target.value)}
            placeholder="Alguien nuevo"
            aria-label="Nombre de alguien nuevo"
          />
          <button
            type="submit"
            className="glass-btn create-league-small-btn"
            disabled={(board.busy && !newcomer.pending) || !newcomer.name.trim()}
          >
            Añadir
          </button>
        </form>
        <button
          type="button"
          className="glass-btn primary-btn board-start"
          disabled={board.busy || gameId === '' || players.length < 3}
          onClick={() => void start()}
        >
          Emparejar ronda 1
        </button>
        {(players.length < 3 || gameId === '') && (
          <p className="poker-note">
            {gameId === '' ? 'Elige un juego.' : 'Hacen falta al menos 3 jugadores.'}
          </p>
        )}
      </section>
    </div>
  );
}
