import { UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { boardNew, boardTournamentLink } from './boardRoutes';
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
import AnimatedNumber from '../AnimatedNumber';
import BoardFelt from './BoardFelt';
import GameStrip from './GameStrip';
import PlayersSheet from './PlayersSheet';
import TableSeats from './TableSeats';
import { nameMap } from './boardFormat';
import { forgetSetup, readSetup, useKeepSetup } from './keptSetup';
import { chooseWithArrows } from './radioKeys';

const FORMATS: { value: TournamentFormat; label: string; hint: string }[] = [
  { value: 'SWISS', label: 'Suizo', hint: 'Cada ronda, contra alguien de tu nivel.' },
  { value: 'LEAGUE', label: 'Liguilla', hint: 'Todos contra todos.' },
  { value: 'KNOCKOUT', label: 'Eliminatoria', hint: 'Quien pierde, fuera.' },
];

const MIN_PLAYERS = 3;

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
  const [peopleOpen, setPeopleOpen] = useState(false);
  const names = useMemo(() => nameMap(league.players), [league.players]);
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
    navigate(boardTournamentLink(created.nightId), { replace: true });
    void board.refresh();
  };

  if (league.tonight?.format)
    return (
      <section className="paper-panel album-sheet poker-panel">
        <h3 className="board-round-title">Hoy ya hay torneo</h3>
        <p className="poker-note">Solo cabe uno al día.</p>
        <Link className="glass-btn primary-btn" to={boardTournamentLink(league.tonight.id)}>
          Ver el torneo
        </Link>
      </section>
    );

  if (games.length === 0)
    return (
      <section className="paper-panel album-sheet poker-panel">
        <h3 className="board-round-title">¿A qué jugáis?</h3>
        <p className="poker-note">
          {league.games.length === 0
            ? 'La liga aún no tiene juegos.'
            : 'Hace falta un juego que no sea cooperativo.'}
        </p>
        <Link className="glass-btn primary-btn" to={boardNew} replace>
          Añadir juego
        </Link>
      </section>
    );

  const game = games.find((item) => item.id === gameId);
  const ready = players.length >= MIN_PLAYERS;
  return (
    <>
      <GameStrip games={games} value={gameId} onChange={setGameId} />
      <BoardFelt
        game={game?.name}
        heading={game ? `Torneo de ${game.name}` : 'Torneo'}
        facts={[
          { label: 'Jugadores', value: <AnimatedNumber value={players.length} /> },
          { label: 'Mínimo', value: MIN_PLAYERS },
        ]}
      >
        <div className="board-formats" role="radiogroup" aria-label="Formato">
          {FORMATS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={format === item.value}
              tabIndex={format === item.value ? 0 : -1}
              onKeyDown={chooseWithArrows}
              onClick={() => setFormat(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="board-felt-hint">{FORMATS.find((item) => item.value === format)?.hint}</p>
        <TableSeats
          players={players}
          names={names}
          onOpen={() => setPeopleOpen(true)}
          free={!!ready}
        />
        {ready ? (
          <button
            type="button"
            className="glass-btn primary-btn board-start"
            disabled={board.busy || gameId === ''}
            onClick={() => void start()}
          >
            {gameId === '' ? 'Elige un juego' : 'Emparejar ronda 1'}
          </button>
        ) : (
          <button
            type="button"
            className="glass-btn primary-btn board-start"
            aria-haspopup="dialog"
            onClick={() => setPeopleOpen(true)}
          >
            <UserPlus size={22} aria-hidden="true" />
            Añadir jugadores
          </button>
        )}
      </BoardFelt>
      {peopleOpen && (
        <PlayersSheet
          league={league}
          selected={players}
          newcomer={newcomer}
          busy={board.busy}
          onToggle={(id) =>
            setPlayers((current) =>
              current.includes(id) ? current.filter((one) => one !== id) : [...current, id],
            )
          }
          onClear={() => setPlayers([])}
          onClose={() => setPeopleOpen(false)}
        />
      )}
    </>
  );
}
