import SelectMenu from '../components/SelectMenu';
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useNavigate } from 'react-router-dom';
import PaperLoading from '../components/PaperLoading';
import { Pencil } from 'lucide-react';
import LeagueUnavailable from '../components/LeagueUnavailable';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import GameArt from '../components/board/GameArt';
import GameEditor, { UNSAVED_GAME } from '../components/board/GameEditor';
import { RosterAvatar } from '../components/RosterFaces';
import GamePicker from '../components/board/GamePicker';
import { chooseWithArrows, focusOnMount } from '../components/board/radioKeys';
import { forgetSetup, readSetup, useKeepSetup } from '../components/board/keptSetup';
import { alreadySaved, fieldChanges } from '../components/board/gameChanges';
import { formatDay, leaguePointsSummary, rulesSummary } from '../components/board/boardFormat';
import { withoutNight, withoutPlayer } from '../components/board/boardOptimistic';
import { useBoardLeague } from '../hooks/useBoardLeague';
import {
  addBoardGame,
  addBoardPlayer,
  claimBoardPlayer,
  deleteBoardGame,
  deleteBoardPlayer,
  deleteNight,
  mergeBoardPlayer,
  renameBoardPlayer,
  scheduleNight,
  startTournament,
  updateBoardGame,
  type BoardGame,
  type BoardLeague,
  type GameDraft,
  type TournamentFormat,
} from '../services/endpoints/board';
import { isApiError } from '../services/apiError';
import { confirmAction } from '../utils/confirmAction';
import {
  leaveDialog,
  unsavedChangesMessage,
  useUnsavedChangesStore,
} from '../utils/unsavedChanges';
import { listUndoToast } from '../utils/listUndoToast';
import { useNameQueue } from '../hooks/useNameQueue';
import Field from '../components/Field';

type Board = ReturnType<typeof useBoardLeague>;

/** Liga: jugadores, juegos, invitar, programar quedadas, torneos y borrar o salir. */
export default function BoardLeaguePage({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const { league, query } = board;
  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <LeagueUnavailable error={query.error} onRetry={() => query.refetch()} />;

  return (
    <BoardPeople league={league}>
      <section className="poker board board-settings">
        <h1 className="sr-only">Liga</h1>
        <Players board={board} league={league} />
        <Games board={board} league={league} />
        <Nights board={board} league={league} />
        <Tournament key={league.id} board={board} league={league} />
      </section>
    </BoardPeople>
  );
}

function Players({ board, league }: { board: Board; league: BoardLeague }) {
  const names = useNameQueue(
    async (name) =>
      !!(await board.change(() => addBoardPlayer(league.id, name), 'No se pudo añadir')),
  );
  const [editing, setEditing] = useState<number | null>(null);
  const [rename, setRename] = useState('');
  const [mergeInto, setMergeInto] = useState<number | ''>('');
  // Al cerrarse el editor, el foco va a la fila de quien queda.
  const [closedOn, setClosedOn] = useState<number | null>(null);
  const editingPlayer = league.players.find((player) => player.id === editing);
  // Dos con cuenta son dos personas: el servidor no los junta.
  const mergeable = league.players.filter(
    (player) => player.id !== editing && !(player.linked && editingPlayer?.linked),
  );

  return (
    <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-players-title">
      <h2 id="board-players-title">
        Jugadores <span className="title-count">{league.players.length}</span>
      </h2>
      <ul className="board-player-list">
        {league.players.map((player) => (
          <li key={player.id}>
            <RosterAvatar playerId={player.id} name={player.name} size={36} zoomable />
            {league.admin || player.me ? (
              <button
                type="button"
                className="create-league-link"
                ref={closedOn === player.id ? focusOnMount : undefined}
                onClick={() => {
                  setClosedOn(null);
                  setEditing(player.id === editing ? null : player.id);
                  setRename(player.name);
                  setMergeInto('');
                }}
              >
                {player.name}
                <Pencil size={13} aria-hidden="true" />
              </button>
            ) : (
              <strong className="text-sm">{player.name}</strong>
            )}
            <span className="board-chip-sub">
              {player.me ? 'tú' : player.linked ? 'con cuenta' : 'sin cuenta'} · {player.matches}{' '}
              {player.matches === 1 ? 'partida' : 'partidas'}
            </span>
            {!player.linked && league.canSayWho && (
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
        <div key={editingPlayer.id} ref={showEditor} className="board-edit panel-in scroll-mt-20">
          <form
            className="board-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void board
                .change(
                  () => renameBoardPlayer(league.id, editingPlayer.id, rename),
                  'No se pudo cambiar',
                )
                .then((next) => {
                  if (!next) return;
                  setEditing(null);
                  setClosedOn(editingPlayer.id);
                });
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
              {mergeable.length > 0 && (
                <div className="board-inline-form">
                  <SelectMenu
                    className="glass-input"
                    label="Juntar con"
                    placeholder="Es la misma persona que…"
                    value={String(mergeInto)}
                    onChange={(value) => setMergeInto(Number(value))}
                    items={mergeable.map((player) => ({
                      value: String(player.id),
                      label: player.name,
                    }))}
                  />
                  <button
                    type="button"
                    className="glass-btn create-league-small-btn"
                    disabled={board.busy || mergeInto === ''}
                    onClick={async () => {
                      const into = league.players.find((player) => player.id === mergeInto)?.name;
                      const confirmed = await confirmAction({
                        title: `¿Juntar a ${editingPlayer.name} con ${into}?`,
                        message: `Las partidas de ${editingPlayer.name} pasan a ${into}. No se puede deshacer.`,
                        confirmLabel: 'Juntar',
                      });
                      if (!confirmed) return;
                      const next = await board.change(
                        () => mergeBoardPlayer(league.id, editingPlayer.id, Number(mergeInto)),
                        'No se pudieron juntar',
                      );
                      if (!next) return;
                      setEditing(null);
                      setClosedOn(Number(mergeInto));
                    }}
                  >
                    Juntar
                  </button>
                </div>
              )}
              {!editingPlayer.linked && editingPlayer.matches === 0 && (
                <button
                  type="button"
                  className="glass-btn danger-btn create-league-small-btn"
                  disabled={board.busy}
                  onClick={() => {
                    // Sin cuenta ni partidas solo tiene nombre: volver a añadirlo lo deja igual (T13).
                    const removed = editingPlayer.name;
                    // Desaparece al momento; si el servidor lo rechaza, vuelve y se avisa.
                    void board
                      .changeOptimistic(
                        () => deleteBoardPlayer(league.id, editingPlayer.id),
                        'No se pudo quitar',
                        (current) => withoutPlayer(current, editingPlayer.id),
                      )
                      .then((next) => {
                        if (!next) return;
                        setEditing(null);
                        listUndoToast(
                          `${removed} quitado`,
                          () =>
                            board.change(
                              () => addBoardPlayer(league.id, removed),
                              'No se pudo deshacer',
                            ),
                          `board-player-${editingPlayer.id}`,
                        );
                      });
                  }}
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
          void names.submit();
        }}
      >
        <input
          className="glass-input"
          value={names.name}
          maxLength={40}
          onChange={(event) => names.write(event.target.value)}
          placeholder="Nombre"
          aria-label="Nombre del jugador nuevo"
        />
        <button
          type="submit"
          className="glass-btn create-league-small-btn"
          disabled={(board.busy && !names.pending) || !names.name.trim()}
        >
          Añadir
        </button>
      </form>
    </section>
  );
}

/** El editor se abre bajo la lista: con muchas filas quedaba fuera de la pantalla y parecía que no pasaba nada. */
function showEditor(node: HTMLElement | null) {
  node?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
}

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
      submitLabel="Guardar"
      busy={board.busy}
      onSubmit={(value) =>
        void board.change(() => save(value), 'No se pudo guardar').then((next) => next && onDone())
      }
      onCancel={onDone}
    />
  );
}

function Games({ board, league }: { board: Board; league: BoardLeague }) {
  const [adding, setAdding] = useState(false);
  // Al cerrar el catálogo, el foco vuelve al botón que lo abrió.
  const [added, setAdded] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  // Borrar un juego se lleva sus partidas y recalcula el ranking, algo que la pantalla no puede
  // anticipar: en vez de fingir el resultado, la fila se atenúa («Eliminando…») hasta que contesta.
  const [removing, setRemoving] = useState<number | null>(null);
  const removeSent = useRef(false);
  const game = league.games.find((item) => item.id === editing);
  // Otro ha borrado el juego con el editor abierto: se dice, porque lo escrito se va con él.
  const gone = editing !== null && !game;
  useEffect(() => {
    if (gone) toast.error('Este juego ya no existe: lo han borrado');
  }, [gone]);
  /** Abre un juego o, con `null`, el catálogo, y cierra lo que hubiera; con cambios sin guardar, pregunta antes. */
  const edit = async (id: number | null) => {
    const unsaved =
      (editing !== null || adding) &&
      unsavedChangesMessage(useUnsavedChangesStore.getState()) !== null;
    if (unsaved && !(await confirmAction(leaveDialog(UNSAVED_GAME)))) return;
    setEditing(id === editing ? null : id);
    setAdding(id === null);
    setAdded(id === null);
  };

  return (
    <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-games-title">
      <h2 id="board-games-title">
        Juegos <span className="title-count">{league.games.length}</span>
      </h2>
      {league.games.length === 0 && !adding && <p className="poker-note">Todavía no hay juegos.</p>}
      <ul className="board-player-list">
        {league.games.map((item) => (
          <li
            key={item.id}
            className={removing === item.id ? 'is-removing' : undefined}
            aria-busy={removing === item.id || undefined}
          >
            <GameArt name={item.name} />
            <button
              type="button"
              className="create-league-link"
              disabled={removing === item.id}
              onClick={() => void edit(item.id)}
            >
              {item.name}
              <Pencil size={13} aria-hidden="true" />
            </button>
            <span className="board-chip-sub">
              {removing === item.id
                ? 'Eliminando…'
                : `${rulesSummary(item.sheet, item.rules)} · ${item.played} ${
                    item.played === 1 ? 'partida' : 'partidas'
                  }`}
            </span>
          </li>
        ))}
      </ul>
      {game && (
        <div key={game.id} ref={showEditor} className="board-edit panel-in scroll-mt-20">
          <p className="poker-note">
            Puntos de liga: {leaguePointsSummary(game.rules, game.sheet)}
          </p>
          {game.played > 0 && (
            <p className="poker-note">Lo que cambies vale para las partidas nuevas.</p>
          )}
          <EditGame board={board} league={league} game={game} onDone={() => setEditing(null)} />
          {league.admin && (
            <button
              type="button"
              className="glass-btn danger-btn create-league-small-btn"
              disabled={board.busy}
              onClick={async () => {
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
                if (confirmed && !removeSent.current) {
                  removeSent.current = true;
                  setRemoving(game.id);
                  setEditing(null);
                  const next = await board.change(
                    () => deleteBoardGame(league.id, game.id),
                    'No se pudo borrar',
                  );
                  setRemoving(null);
                  removeSent.current = false;
                  // Si el servidor lo rechaza, el juego vuelve a estar como estaba, con su editor abierto.
                  if (!next) setEditing(game.id);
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
          ref={added ? focusOnMount : undefined}
          onClick={() => void edit(null)}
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
  // La de hoy también se quita, mientras no se haya jugado nada.
  const { tonight } = league;
  const nights =
    tonight?.scheduled && !tonight.format && tonight.matches.length === 0
      ? [tonight, ...league.upcoming]
      : league.upcoming;
  return (
    <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-nights-title">
      <h2 id="board-nights-title">Próxima quedada</h2>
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
        <Field label="Día">
          <input
            className="glass-input"
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </Field>
        <Field label="Nombre" optional>
          <input
            className="glass-input"
            value={title}
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Catán del viernes"
          />
        </Field>
        <button
          type="submit"
          className="glass-btn create-league-small-btn"
          disabled={board.busy || !day}
        >
          Programar
        </button>
      </form>
      {nights.length > 0 && (
        <ul className="board-player-list">
          {nights.map((night) => (
            <li key={night.id}>
              <span>
                {night.title ? `${night.title} · ` : ''}
                {formatDay(night.playedOn)}
              </span>
              {night.canDelete !== false && (
                <button
                  type="button"
                  className="glass-btn create-league-small-btn"
                  disabled={board.busy}
                  onClick={async () => {
                    const label = night.title || formatDay(night.playedOn);
                    // Sin respuestas ni partidas, programarla otra vez la deja igual: se deshace.
                    // Si ya hay respuestas se perderían, así que se confirma antes.
                    const restorable =
                      night.attendance.length === 0 && night.matches.length === 0 && !night.format;
                    if (!restorable) {
                      const confirmed = await confirmAction({
                        title: '¿Quitar la quedada?',
                        message: 'Se pierden las respuestas de quien ya ha contestado.',
                        confirmLabel: 'Quitar',
                      });
                      if (!confirmed) return;
                    }
                    // Sale de la lista al momento; si el servidor lo rechaza, vuelve y se avisa.
                    const next = await board.changeOptimistic(
                      () => deleteNight(league.id, night.id),
                      'No se pudo quitar',
                      (current) => withoutNight(current, night.id),
                    );
                    if (next && restorable) {
                      listUndoToast(
                        `Quedada «${label}» quitada`,
                        () =>
                          board.change(
                            () => scheduleNight(league.id, night.playedOn, night.title ?? ''),
                            'No se pudo deshacer',
                          ),
                        `board-night-${night.id}`,
                      );
                    }
                  }}
                >
                  Quitar
                </button>
              )}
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
    hint: 'Cada ronda, contra alguien de tu nivel.',
  },
  { value: 'LEAGUE', label: 'Liguilla', hint: 'Todos contra todos.' },
  { value: 'KNOCKOUT', label: 'Eliminatoria', hint: 'Quien pierde, fuera.' },
];

/** Lo elegido para el torneo, que se conserva si se sale sin empezarlo. */
interface TournamentSetup {
  format: TournamentFormat;
  gameId: number | '';
  players: number[];
}

function Tournament({ board, league }: { board: Board; league: BoardLeague }) {
  const navigate = useNavigate();
  const [kept] = useState(() => readSetup<TournamentSetup>('boardtournament', league.id));
  const [open, setOpen] = useState(kept !== undefined);
  // Al abrir y cerrar el formulario, el foco va a él y vuelve al botón; al volver a la pantalla, no.
  const [tapped, setTapped] = useState(false);
  const [format, setFormat] = useState<TournamentFormat>(kept?.format ?? 'SWISS');
  const [chosenGame, setGameId] = useState<number | ''>(kept?.gameId ?? '');
  const [chosen, setPlayers] = useState<number[]>(kept?.players ?? []);
  const games = league.games.filter((game) => game.sheet !== 'COOP');
  // Lo elegido puede haberse borrado mientras tanto.
  const gameId = games.some((game) => game.id === chosenGame) ? chosenGame : '';
  const players = chosen.filter((id) => league.players.some((player) => player.id === id));
  const started = format !== 'SWISS' || gameId !== '' || players.length > 0;
  useKeepSetup(
    'boardtournament',
    league.id,
    open && started && !league.tonight?.format ? { format, gameId, players } : null,
  );

  return (
    <section
      className="paper-panel album-sheet poker-panel"
      aria-labelledby="board-tournament-title"
    >
      <h2 id="board-tournament-title">Torneo</h2>
      {league.tonight?.format ? (
        <>
          <p className="poker-note">Solo cabe uno al día y hoy ya hay uno.</p>
          <Link className="glass-btn create-league-small-btn" to={`/torneo?n=${league.tonight.id}`}>
            Ver el torneo
          </Link>
        </>
      ) : !open ? (
        <>
          <button
            type="button"
            className="glass-btn create-league-small-btn"
            disabled={games.length === 0}
            aria-describedby={games.length === 0 ? 'board-tournament-missing' : undefined}
            ref={tapped ? focusOnMount : undefined}
            onClick={() => {
              setOpen(true);
              setTapped(true);
            }}
          >
            Empezar un torneo hoy
          </button>
          {games.length === 0 && (
            <p id="board-tournament-missing" className="poker-note">
              {league.games.length === 0
                ? 'Añade antes un juego.'
                : 'Añade antes un juego que no sea cooperativo.'}
            </p>
          )}
        </>
      ) : (
        <div className="board-editor board-tournament-form panel-in">
          <div className="board-chips board-format-chips" role="radiogroup" aria-label="Formato">
            {TOURNAMENT_FORMATS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={format === item.value}
                tabIndex={format === item.value ? 0 : -1}
                ref={tapped && format === item.value ? focusOnMount : undefined}
                onKeyDown={chooseWithArrows}
                className={`board-chip${format === item.value ? ' is-on' : ''}`}
                onClick={() => setFormat(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="poker-note">
            {TOURNAMENT_FORMATS.find((item) => item.value === format)?.hint}
          </p>
          <Field label="Juego">
            <SelectMenu
              className="glass-input"
              label="Juego"
              placeholder="Elige juego"
              value={String(gameId)}
              onChange={(value) => setGameId(Number(value))}
              items={games.map((game) => ({ value: String(game.id), label: game.name }))}
            />
          </Field>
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
                    }).catch(async (reason: unknown) => {
                      if (!isApiError(reason, 409)) throw reason;
                      // Otro lo ha empezado a la vez: se va al suyo.
                      const tonight = (await board.query.refetch()).data?.tonight;
                      if (!tonight?.format) throw reason;
                      return { nightId: tonight.id };
                    }),
                  'No se pudo empezar el torneo',
                );
                if (!created) return;
                forgetSetup('boardtournament', league.id);
                navigate(`/torneo?n=${created.nightId}`);
                void board.refresh();
              }}
            >
              Emparejar la primera ronda
            </button>
            <button
              type="button"
              className="glass-btn"
              onClick={() => {
                setOpen(false);
                setTapped(true);
              }}
            >
              Cancelar
            </button>
          </div>
          {players.length < 3 && <p className="poker-note">Hacen falta al menos 3 jugadores.</p>}
        </div>
      )}
    </section>
  );
}
