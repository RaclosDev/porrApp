import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import PaperLoading from '../components/PaperLoading';
import LeagueUnavailable from '../components/LeagueUnavailable';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import MatchSheet, { type SheetActions } from '../components/board/MatchSheet';
import NewMatch from '../components/board/NewMatch';
import { matchCard } from '../components/board/boardCards';
import { nameMap } from '../components/board/boardFormat';
import { shareResult } from '../components/board/shareCard';
import { useBoardLeague } from '../hooks/useBoardLeague';
import {
  addEntry,
  deleteEntry,
  deleteMatch,
  editEntry,
  fetchMatch,
  finishMatch,
  regroupMatch,
  rematch,
  reopenMatch,
  setMatchFields,
  type BoardMatch,
} from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';
import { confirmAction } from '../utils/confirmAction';
import { copyWithToast } from '../utils/leagueInvite';

const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`.padEnd(36, '0');

/** Partida: con `?m=` la hoja de esa partida; sin nada, empezar una nueva. */
export default function BoardMatchPage({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const [params] = useSearchParams();
  const matchId = params.get('m');
  const { league, query } = board;

  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <LeagueUnavailable error={query.error} onRetry={() => query.refetch()} />;

  return (
    <BoardPeople league={league}>
      <section className="poker board board-play">
        {matchId ? (
          <SheetView key={matchId} board={board} matchId={matchId} />
        ) : (
          <>
            <header className="create-league-header tracker-head">
              <div>
                <h1 className="m-0 poster-title text-[1.75rem] text-[var(--text-main)]">
                  Nueva partida
                </h1>
                <p className="create-league-progress">{league.name}</p>
              </div>
              <Link to="/" className="glass-btn create-league-small-btn">
                Volver a la mesa
              </Link>
            </header>
            <NewMatch board={board} league={league} />
          </>
        )}
      </section>
    </BoardPeople>
  );
}

function SheetView({
  board,
  matchId,
}: {
  board: ReturnType<typeof useBoardLeague>;
  matchId: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const league = board.league!;
  const names = useMemo(() => nameMap(league.players), [league.players]);
  const [regrouping, setRegrouping] = useState(false);
  const match = useQuery({
    queryKey: queryKeys.boardMatch(board.id, matchId),
    queryFn: () => fetchMatch(board.id, matchId),
    retry: false,
  });

  if (match.isPending) return <PaperLoading label="Cargando la partida" />;
  if (!match.data) return <LeagueUnavailable error={match.error} onRetry={() => match.refetch()} />;
  const current: BoardMatch = match.data;
  const id = current.id;

  const actions: SheetActions = {
    busy: board.busy,
    add: async (values) =>
      !!(await board.changeMatch(
        () => addEntry(league.id, id, { clientRequestId: newRequestId(), values }),
        'No se pudo apuntar',
      )),
    edit: async (entryId, values) =>
      !!(await board.changeMatch(
        () => editEntry(league.id, id, entryId, { expectedVersion: current.version, values }),
        'No se pudo corregir',
      )),
    remove: async (entryId) =>
      !!(await board.changeMatch(
        () => deleteEntry(league.id, id, entryId, current.version),
        'No se pudo borrar',
      )),
    removeLast: async (entryNumber) => {
      // Lo último de la partida tal como está ahora, no como estaba al apuntar.
      const latest =
        queryClient.getQueryData<BoardMatch>(queryKeys.boardMatch(board.id, matchId)) ?? current;
      const last = latest.entries[latest.entries.length - 1];
      if (!last || last.number !== entryNumber) {
        throw new Error('Ya se ha apuntado algo después, no se puede deshacer');
      }
      return !!(await board.changeMatch(
        () => deleteEntry(league.id, id, last.id, latest.version),
        'No se pudo deshacer',
      ));
    },
    finish: (points) =>
      void board.changeMatch(
        () => finishMatch(league.id, id, undefined, points),
        'No se pudo terminar',
      ),
    reopen: () => void board.changeMatch(() => reopenMatch(league.id, id), 'No se pudo reabrir'),
    rematch: async () => {
      const next = await board.changeMatch(
        () => rematch(league.id, id),
        'No se pudo empezar la revancha',
      );
      if (next) navigate(`/partida?m=${next.id}`);
    },
    newGame: () => navigate('/partida'),
    share: () => void shareResult(matchCard(current, names)),
    watchLink: () =>
      copyWithToast(
        `${window.location.origin}/ver/${current.watchToken}`,
        'Enlace copiado: quien lo abra ve la partida en directo, sin cuenta',
      ),
    deleteMatch: async () => {
      const confirmed = await confirmAction({
        title: current.status === 'PLAYING' ? '¿Quitar la partida?' : '¿Borrar la partida?',
        message: 'Se borra con todo lo apuntado y deja de contar en el ranking.',
        confirmLabel: 'Quitar',
      });
      if (!confirmed) return;
      const done = await board.run(() => deleteMatch(league.id, id), 'No se pudo quitar');
      if (done === null) return;
      queryClient.removeQueries({ queryKey: queryKeys.boardMatch(board.id, id) });
      await board.refresh();
      navigate('/', { replace: true });
    },
    saveFields: (fields, sideFields) =>
      void board.changeMatch(
        () => setMatchFields(league.id, id, { fields, sideFields }),
        'No se pudieron guardar',
      ),
    regroup:
      current.rules.teams === 'TEAMS' || current.rules.teams === 'FACTIONS'
        ? () => setRegrouping(true)
        : undefined,
  };

  return (
    <>
      <header className="create-league-header tracker-head">
        <div>
          <h1 className="m-0 poster-title text-[1.75rem] text-[var(--text-main)]">
            {current.gameName}
          </h1>
          <p className="create-league-progress">
            {current.status === 'PLAYING' ? 'En juego' : 'Terminada'} · {league.name}
          </p>
        </div>
        <Link to="/" className="glass-btn create-league-small-btn">
          Mesa
        </Link>
      </header>
      {regrouping ? (
        <Regroup
          match={current}
          names={names}
          busy={board.busy}
          onCancel={() => setRegrouping(false)}
          onSave={async (sides) => {
            const next = await board.changeMatch(
              () => regroupMatch(league.id, id, sides),
              'No se pudieron cambiar los equipos',
            );
            if (next) setRegrouping(false);
          }}
        />
      ) : (
        <section className="paper-panel album-sheet poker-panel">
          <MatchSheet match={current} names={names} actions={actions} />
        </section>
      )}
    </>
  );
}

/** Rehacer parejas o bandos antes de apuntar nada (en Hombres lobo, al acabar). */
function Regroup({
  match,
  names,
  busy,
  onCancel,
  onSave,
}: {
  match: BoardMatch;
  names: Map<number, string>;
  busy: boolean;
  onCancel: () => void;
  onSave: (sides: number[][]) => void;
}) {
  const players = match.sides.flatMap((side) => side.playerIds);
  const count = Math.max(2, match.sides.length);
  const [teamOf, setTeamOf] = useState<Record<number, number>>(() =>
    Object.fromEntries(
      match.sides.flatMap((side, index) => side.playerIds.map((id) => [id, index])),
    ),
  );
  const sides = Array.from({ length: count }, (_, index) =>
    players.filter((id) => (teamOf[id] ?? 0) === index),
  ).filter((side) => side.length > 0);

  return (
    <section className="paper-panel album-sheet tracker-section">
      <h2 className="tracker-heading">{match.rules.teams === 'FACTIONS' ? 'Bandos' : 'Equipos'}</h2>
      <ul className="board-team-list">
        {players.map((id) => (
          <li key={id}>
            <span>{names.get(id)}</span>
            <div
              className="board-team-buttons"
              role="radiogroup"
              aria-label={`Lado de ${names.get(id)}`}
            >
              {Array.from({ length: count }, (_, index) => (
                <button
                  key={index}
                  type="button"
                  role="radio"
                  aria-checked={(teamOf[id] ?? 0) === index}
                  className={`board-team-btn team-${index}${(teamOf[id] ?? 0) === index ? ' is-on' : ''}`}
                  onClick={() => setTeamOf((current) => ({ ...current, [id]: index }))}
                >
                  {index + 1}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <div className="tracker-actions">
        <button
          type="button"
          className="glass-btn primary-btn"
          disabled={busy || sides.length < 2}
          onClick={() => onSave(sides)}
        >
          Guardar
        </button>
        <button type="button" className="glass-btn" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </section>
  );
}
