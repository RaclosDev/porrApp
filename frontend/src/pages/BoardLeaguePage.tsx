import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import PaperLoading from '../components/PaperLoading';
import TrackerInvite from '../components/tracker/TrackerInvite';
import TrackerUnavailable from '../components/tracker/TrackerUnavailable';
import GameEditor from '../components/board/GameEditor';
import GamePicker from '../components/board/GamePicker';
import { formatDay, leaguePointsSummary, rulesSummary } from '../components/board/boardFormat';
import { useBoardLeague } from '../hooks/useBoardLeague';
import {
  addBoardGame,
  addBoardPlayer,
  claimBoardPlayer,
  deleteBoardGame,
  deleteBoardLeague,
  deleteBoardPlayer,
  deleteNight,
  leaveBoardLeague,
  mergeBoardPlayer,
  renameBoardPlayer,
  scheduleNight,
  startTournament,
  updateBoardGame,
  type BoardLeague,
  type TournamentFormat,
} from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';
import { confirmAction } from '../utils/confirmAction';
import { errorMessage } from '../utils/errors';

type Board = ReturnType<typeof useBoardLeague>;

/** Liga: jugadores, juegos, invitar, programar quedadas, torneos y borrar o salir. */
export default function BoardLeaguePage({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const { league, query } = board;
  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <TrackerUnavailable error={query.error} />;

  return (
    <section className="view-section active create-league tracker board">
      <header className="create-league-header tracker-head">
        <div>
          <h1 className="m-0 poster-title text-[1.8rem] text-[var(--text-main)]">Liga</h1>
          <p className="create-league-progress">{league.name}</p>
        </div>
      </header>
      <Players board={board} league={league} />
      <TrackerInvite tracker={league} />
      <Games board={board} league={league} />
      <Nights board={board} league={league} />
      <Tournament board={board} league={league} />
      <Danger board={board} league={league} />
    </section>
  );
}

function Players({ board, league }: { board: Board; league: BoardLeague }) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [rename, setRename] = useState('');
  const [mergeInto, setMergeInto] = useState<number | ''>('');
  const editingPlayer = league.players.find((player) => player.id === editing);

  return (
    <section
      className="paper-panel album-sheet tracker-section"
      aria-labelledby="board-players-title"
    >
      <h2 id="board-players-title" className="tracker-heading">
        Jugadores ({league.players.length})
      </h2>
      <ul className="board-player-list">
        {league.players.map((player) => (
          <li key={player.id}>
            <button
              type="button"
              className="create-league-link"
              onClick={() => {
                setEditing(player.id === editing ? null : player.id);
                setRename(player.name);
                setMergeInto('');
              }}
            >
              {player.name}
            </button>
            <span className="board-chip-sub">
              {player.me ? 'tú' : player.linked ? 'con cuenta' : 'sin cuenta'} · {player.matches}{' '}
              partidas
            </span>
            {!player.linked && !league.myPlayerId && (
              <button
                type="button"
                className="glass-btn create-league-small-btn"
                disabled={board.busy}
                onClick={() =>
                  void board.change(
                    () => claimBoardPlayer(league.id, player.id),
                    'No se pudo elegir',
                  )
                }
              >
                Soy yo
              </button>
            )}
          </li>
        ))}
      </ul>

      {editingPlayer && (league.admin || editingPlayer.me) && (
        <div className="board-edit">
          <form
            className="board-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void board
                .change(
                  () => renameBoardPlayer(league.id, editingPlayer.id, rename),
                  'No se pudo cambiar',
                )
                .then((next) => next && setEditing(null));
            }}
          >
            <input
              className="glass-input"
              value={rename}
              maxLength={40}
              onChange={(event) => setRename(event.target.value)}
              aria-label={`Nuevo nombre de ${editingPlayer.name}`}
            />
            <button
              type="submit"
              className="glass-btn create-league-small-btn"
              disabled={board.busy}
            >
              Cambiar nombre
            </button>
          </form>
          {league.admin && (
            <>
              <div className="board-inline-form">
                <select
                  className="glass-input"
                  value={mergeInto}
                  onChange={(event) =>
                    setMergeInto(event.target.value ? Number(event.target.value) : '')
                  }
                  aria-label="Juntar con"
                >
                  <option value="">Es la misma persona que…</option>
                  {league.players
                    .filter((player) => player.id !== editingPlayer.id)
                    .map((player) => (
                      <option key={player.id} value={player.id}>
                        {player.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="glass-btn create-league-small-btn"
                  disabled={board.busy || mergeInto === ''}
                  onClick={() =>
                    void board
                      .change(
                        () => mergeBoardPlayer(league.id, editingPlayer.id, Number(mergeInto)),
                        'No se pudieron juntar',
                      )
                      .then((next) => next && setEditing(null))
                  }
                >
                  Juntar
                </button>
              </div>
              {!editingPlayer.linked && editingPlayer.matches === 0 && (
                <button
                  type="button"
                  className="glass-btn danger-btn create-league-small-btn"
                  disabled={board.busy}
                  onClick={() =>
                    void board
                      .change(
                        () => deleteBoardPlayer(league.id, editingPlayer.id),
                        'No se pudo quitar',
                      )
                      .then((next) => next && setEditing(null))
                  }
                >
                  Quitar a {editingPlayer.name}
                </button>
              )}
            </>
          )}
        </div>
      )}

      <form
        className="board-inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void board
            .change(() => addBoardPlayer(league.id, name), 'No se pudo añadir')
            .then((next) => next && setName(''));
        }}
      >
        <input
          className="glass-input"
          value={name}
          maxLength={40}
          onChange={(event) => setName(event.target.value)}
          placeholder="Nombre (no hace falta cuenta)"
          aria-label="Nombre del jugador nuevo"
        />
        <button
          type="submit"
          className="glass-btn create-league-small-btn"
          disabled={board.busy || !name.trim()}
        >
          Añadir
        </button>
      </form>
    </section>
  );
}

function Games({ board, league }: { board: Board; league: BoardLeague }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const game = league.games.find((item) => item.id === editing);

  return (
    <section
      className="paper-panel album-sheet tracker-section"
      aria-labelledby="board-games-title"
    >
      <h2 id="board-games-title" className="tracker-heading">
        Juegos ({league.games.length})
      </h2>
      {league.games.length === 0 && !adding && (
        <p className="tracker-note">
          Añade los juegos a los que jugáis; también se añaden al empezar una partida.
        </p>
      )}
      <ul className="board-player-list">
        {league.games.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="create-league-link"
              onClick={() => setEditing(item.id === editing ? null : item.id)}
            >
              {item.name}
            </button>
            <span className="board-chip-sub">
              {rulesSummary(item.sheet, item.rules)} · {item.played} partidas
            </span>
          </li>
        ))}
      </ul>
      {game && (
        <div className="board-edit">
          <p className="tracker-note">
            Los cambios valen para las partidas nuevas; las ya jugadas no cambian. Puntos de liga
            ahora: {leaguePointsSummary(game.rules)}.
          </p>
          <GameEditor
            key={game.id}
            initial={{ name: game.name, sheet: game.sheet, rules: game.rules }}
            submitLabel="Guardar"
            busy={board.busy}
            onSubmit={(value) =>
              void board
                .change(() => updateBoardGame(league.id, game.id, value), 'No se pudo guardar')
                .then((next) => next && setEditing(null))
            }
            onCancel={() => setEditing(null)}
          />
          {league.admin && (
            <button
              type="button"
              className="glass-btn danger-btn create-league-small-btn"
              disabled={board.busy}
              onClick={async () => {
                const confirmed = await confirmAction({
                  title: `¿Borrar ${game.name}?`,
                  message: `Se borran también sus ${game.played} partidas y dejan de contar en el ranking.`,
                  confirmLabel: 'Borrar juego',
                });
                if (confirmed) {
                  const next = await board.change(
                    () => deleteBoardGame(league.id, game.id),
                    'No se pudo borrar',
                  );
                  if (next) setEditing(null);
                }
              }}
            >
              Borrar juego
            </button>
          )}
        </div>
      )}
      {adding ? (
        <GamePicker
          busy={board.busy}
          taken={league.games.map((item) => item.name)}
          onPick={async (draft) => {
            const created = await board.run(
              () => addBoardGame(league.id, draft),
              'No se pudo añadir',
            );
            if (created) {
              setAdding(false);
              await board.refresh();
            }
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button
          type="button"
          className="glass-btn create-league-small-btn"
          onClick={() => setAdding(true)}
        >
          + Añadir juego
        </button>
      )}
    </section>
  );
}

function Nights({ board, league }: { board: Board; league: BoardLeague }) {
  const [day, setDay] = useState('');
  const [title, setTitle] = useState('');
  return (
    <section
      className="paper-panel album-sheet tracker-section"
      aria-labelledby="board-nights-title"
    >
      <h2 id="board-nights-title" className="tracker-heading">
        Programar una quedada
      </h2>
      <p className="tracker-note">
        Opcional: sale en la Mesa con su «¿vienes?». Si no, la quedada de hoy se crea sola con la
        primera partida.
      </p>
      <form
        className="board-grid-2"
        onSubmit={(event) => {
          event.preventDefault();
          void board
            .change(() => scheduleNight(league.id, day, title), 'No se pudo programar')
            .then((next) => {
              if (next) {
                setDay('');
                setTitle('');
              }
            });
        }}
      >
        <label className="board-label">
          Día
          <input
            className="glass-input"
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </label>
        <label className="board-label">
          Nombre (opcional)
          <input
            className="glass-input"
            value={title}
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Catán del viernes"
          />
        </label>
        <button
          type="submit"
          className="glass-btn create-league-small-btn"
          disabled={board.busy || !day}
        >
          Programar
        </button>
      </form>
      {league.upcoming.length > 0 && (
        <ul className="board-player-list">
          {league.upcoming.map((night) => (
            <li key={night.id}>
              <span>
                {night.title ? `${night.title} · ` : ''}
                {formatDay(night.playedOn)}
              </span>
              <button
                type="button"
                className="glass-btn create-league-small-btn"
                disabled={board.busy}
                onClick={() =>
                  void board.change(() => deleteNight(league.id, night.id), 'No se pudo quitar')
                }
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const TOURNAMENT_FORMATS: { value: TournamentFormat; label: string; hint: string }[] = [
  {
    value: 'SWISS',
    label: 'Suizo',
    hint: 'Unas pocas rondas; cada ronda juegas con alguien de tu nivel.',
  },
  { value: 'LEAGUE', label: 'Liguilla', hint: 'Todos contra todos.' },
  { value: 'KNOCKOUT', label: 'Eliminatoria', hint: 'Quien pierde, fuera.' },
];

function Tournament({ board, league }: { board: Board; league: BoardLeague }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<TournamentFormat>('SWISS');
  const [gameId, setGameId] = useState<number | ''>('');
  const [players, setPlayers] = useState<number[]>([]);
  const games = league.games.filter((game) => game.sheet !== 'COOP');
  if (league.tonight?.format) return null;

  return (
    <section
      className="paper-panel album-sheet tracker-section"
      aria-labelledby="board-tournament-title"
    >
      <h2 id="board-tournament-title" className="tracker-heading">
        Torneo
      </h2>
      <p className="tracker-note">
        Para tardes de Magic, Warhammer, ajedrez o futbolín: la app empareja cada ronda, uno contra
        uno, y lleva la clasificación.
      </p>
      {!open ? (
        <button
          type="button"
          className="glass-btn create-league-small-btn"
          disabled={games.length === 0}
          onClick={() => setOpen(true)}
        >
          Empezar un torneo hoy
        </button>
      ) : (
        <div className="board-editor">
          <div className="board-chips" role="radiogroup" aria-label="Formato">
            {TOURNAMENT_FORMATS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={format === item.value}
                className={`board-chip${format === item.value ? ' is-on' : ''}`}
                onClick={() => setFormat(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="tracker-note">
            {TOURNAMENT_FORMATS.find((item) => item.value === format)?.hint}
          </p>
          <label className="board-label">
            Juego
            <select
              className="glass-input"
              value={gameId}
              onChange={(event) => setGameId(event.target.value ? Number(event.target.value) : '')}
            >
              <option value="">Elige juego</option>
              {games.map((game) => (
                <option key={game.id} value={game.id}>
                  {game.name}
                </option>
              ))}
            </select>
          </label>
          <div className="board-chips" role="group" aria-label="Jugadores del torneo">
            {league.players.map((player) => (
              <button
                key={player.id}
                type="button"
                aria-pressed={players.includes(player.id)}
                className={`board-chip${players.includes(player.id) ? ' is-on' : ''}`}
                onClick={() =>
                  setPlayers((current) =>
                    current.includes(player.id)
                      ? current.filter((id) => id !== player.id)
                      : [...current, player.id],
                  )
                }
              >
                {player.name}
              </button>
            ))}
          </div>
          <div className="tracker-actions">
            <button
              type="button"
              className="glass-btn primary-btn"
              disabled={board.busy || gameId === '' || players.length < 3}
              onClick={async () => {
                const created = await board.run(
                  () =>
                    startTournament(league.id, {
                      format,
                      gameId: Number(gameId),
                      playerIds: players,
                    }),
                  'No se pudo empezar el torneo',
                );
                if (created) {
                  await board.refresh();
                  navigate(`/torneo?n=${created.nightId}`);
                }
              }}
            >
              Emparejar la primera ronda
            </button>
            <button type="button" className="glass-btn" onClick={() => setOpen(false)}>
              Cancelar
            </button>
          </div>
          {players.length < 3 && <p className="tracker-note">Hacen falta al menos 3 jugadores.</p>}
        </div>
      )}
    </section>
  );
}

function Danger({ board, league }: { board: Board; league: BoardLeague }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const remove = async () => {
    const confirmed = await confirmAction({
      title: league.admin ? '¿Borrar la liga?' : '¿Salir de la liga?',
      message: league.admin
        ? 'Se borran todas las partidas y el historial para todos. No se puede deshacer.'
        : 'Dejarás de verla; puedes volver a entrar con el enlace.',
      confirmLabel: league.admin ? 'Borrar liga' : 'Salir',
    });
    if (!confirmed) return;
    try {
      await (league.admin ? deleteBoardLeague(league.id) : leaveBoardLeague(league.id));
      queryClient.removeQueries({ queryKey: queryKeys.tracker(board.id) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.trackers() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() }),
      ]);
      navigate('/mis-ligas', { replace: true });
    } catch (reason) {
      toast.error(errorMessage(reason, 'No se pudo completar'));
    }
  };
  return (
    <div className="tracker-actions board-center">
      <button type="button" className="glass-btn danger-btn" onClick={() => void remove()}>
        {league.admin ? 'Borrar la liga' : 'Salir de la liga'}
      </button>
    </div>
  );
}
