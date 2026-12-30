import { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AnimatedNumber from '../components/AnimatedNumber';
import PaperLoading from '../components/PaperLoading';
import LeagueUnavailable from '../components/LeagueUnavailable';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import { leadersText, nameMap, pointsLabel, sideName } from '../components/board/boardFormat';
import { RosterAvatar, RosterName } from '../components/RosterFaces';
import { PlaceBadge } from '../components/PlaceBadge';
import BackToTable from '../components/board/BackToTable';
import DuelRow from '../components/board/DuelRow';
import GameArt from '../components/board/GameArt';
import NewTournament from '../components/board/NewTournament';
import PlayKind from '../components/board/PlayKind';
import RosterPodium from '../components/RosterPodium';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { useFlip } from '../hooks/useFlip';
import {
  cancelTournament,
  fetchTournament,
  nextTournamentRound,
} from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';
import { LIVE_OFFLINE_POLL_MS, useLivePollInterval } from '../services/socketStatus';
import { celebrate } from '../utils/celebrate';
import { confirmAction } from '../utils/confirmAction';

const FORMATS = { SWISS: 'Suizo', LEAGUE: 'Liguilla', KNOCKOUT: 'Eliminatoria' } as const;

/** Torneo: con `?n=` el de esa quedada; sin nada, empezar uno. */
export default function BoardTournament({ leagueId }: { leagueId: string }) {
  const [params] = useSearchParams();
  const nightId = params.get('n');
  return nightId ? (
    <TournamentView leagueId={leagueId} nightId={nightId} />
  ) : (
    <TournamentSetup leagueId={leagueId} />
  );
}

function TournamentSetup({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const { league, query } = board;
  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <LeagueUnavailable error={query.error} onRetry={() => query.refetch()} />;
  return (
    <BoardPeople league={league}>
      <section className="poker board board-play">
        <header className="board-game-head">
          <BackToTable />
          <div>
            <h1 className="m-0 poster-title">Nuevo torneo</h1>
            <p>{league.name}</p>
          </div>
        </header>
        <PlayKind current="/torneo" />
        <NewTournament key={league.id} board={board} league={league} />
      </section>
    </BoardPeople>
  );
}

/** Torneo de una quedada: emparejamientos de cada ronda, clasificación 3-1-0 y pasar de ronda. */
function TournamentView({ leagueId, nightId }: { leagueId: string; nightId: string }) {
  const board = useBoardLeague(leagueId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const names = useMemo(() => nameMap(board.league?.players ?? []), [board.league?.players]);
  const poll = useLivePollInterval();
  const tournament = useQuery({
    queryKey: queryKeys.boardTournament(board.id, nightId),
    queryFn: () => fetchTournament(board.id, nightId),
    retry: false,
    // Con el canal abierto los avisos llegan solos; sin él, un torneo sin acabar se vuelve a pedir.
    refetchInterval: ({ state }) =>
      poll === LIVE_OFFLINE_POLL_MS && state.data?.finished === false && poll,
  });

  // Al terminar una ronda, la clasificación reordena sus filas con un deslizamiento.
  const tableBody = useFlip<HTMLTableSectionElement>(
    tournament.data?.table.map((row) => row.playerId).join(',') ?? '',
  );

  // Al terminarse el torneo mientras se mira, papelitos desde el cromo del ganador (O6), una vez.
  const finished = tournament.data?.finished ?? null;
  const wasFinished = useRef(finished);
  useEffect(() => {
    const justFinished = wasFinished.current === false && finished === true;
    wasFinished.current = finished;
    if (!justFinished) return;
    celebrate({
      key: `board-tournament-${board.id}-${nightId}`,
      from: document.querySelector('.poker-podium .ranking-podium-place-1 .sticker'),
    });
  }, [finished, board.id, nightId]);

  if (board.query.isPending || tournament.isPending)
    return <PaperLoading label="Cargando el torneo" />;
  if (!board.league)
    return <LeagueUnavailable error={board.query.error} onRetry={() => board.query.refetch()} />;
  if (!tournament.data)
    return <LeagueUnavailable error={tournament.error} onRetry={() => tournament.refetch()} />;
  const data = tournament.data;
  const rounds = [...new Set(data.matches.map((match) => match.tournamentRound ?? 0))].sort(
    (a, b) => b - a,
  );

  const next = async () => {
    const result = await board.run(
      () => nextTournamentRound(board.league!.id, data.nightId, data.round + 1),
      'No se pudo emparejar la ronda',
    );
    if (result) {
      queryClient.setQueryData(queryKeys.boardTournament(board.id, nightId), result);
      void board.refresh();
    }
  };

  const cancel = async () => {
    const played = data.matches.filter((match) => match.status === 'FINISHED').length;
    const confirmed = await confirmAction({
      title: '¿Cancelar el torneo?',
      message:
        played > 0
          ? `Se ${played === 1 ? 'borra 1 partida jugada' : `borran ${played} partidas jugadas`} y ${played === 1 ? 'deja' : 'dejan'} de contar en el ranking. No se puede deshacer.`
          : 'Podrás empezar otro con el formato y los jugadores que quieras.',
      confirmLabel: 'Cancelar torneo',
      cancelLabel: 'Volver',
    });
    if (!confirmed) return;
    const done = await board.run(async () => {
      await cancelTournament(board.league!.id, data.nightId);
      return true;
    }, 'No se pudo cancelar el torneo');
    if (!done) return;
    navigate('/', { replace: true });
    queryClient.removeQueries({ queryKey: queryKeys.boardTournament(board.id, nightId) });
    await board.refresh();
  };

  const draws = data.table.some((row) => row.draws > 0);
  const knockout = data.format === 'KNOCKOUT';
  // Empatados en todo (puntos y desempates), comparten puesto: nadie gana por ir antes en la lista.
  // En una eliminatoria van igual quienes han llegado a la misma ronda, caídos en ella o vivos.
  const ranks = data.table.map(
    (row) =>
      data.table.findIndex(
        (other) =>
          other.points === row.points &&
          (knockout
            ? other.eliminated === row.eliminated
            : other.opponentsRate === row.opponentsRate && other.scoreDiff === row.scoreDiff),
      ) + 1,
  );
  const podium = [1, 2, 3]
    .map((place) => ({ place, tied: data.table.filter((_, index) => ranks[index] === place) }))
    .filter(({ tied }) => tied.length > 0);
  const winners = data.table.filter((_, index) => ranks[index] === 1).map((row) => row.name);
  // En una eliminatoria alguien tiene que pasar: el empate se resuelve corrigiendo el resultado.
  const tied = knockout
    ? data.matches.find(
        (match) =>
          match.status === 'FINISHED' &&
          match.tournamentRound === data.round &&
          match.sides.filter((side) => side.placement === 1).length > 1,
      )
    : undefined;
  // De otro día solo reabre quien organiza o quien juega el torneo.
  const { admin, myPlayerId, tonight } = board.league;
  const canFix =
    admin || tonight?.id === data.nightId || data.table.some((row) => row.playerId === myPlayerId);
  /** Quién descansa en una ronda: sigue en el torneo y no sale en ninguna de sus partidas. */
  const restingIn = (round: number) => {
    const playersOf = (matches: typeof data.matches) =>
      new Set(matches.flatMap((match) => match.sides.flatMap((side) => side.playerIds)));
    const playing = playersOf(data.matches.filter((match) => match.tournamentRound === round));
    const later = playersOf(data.matches.filter((match) => (match.tournamentRound ?? 0) > round));
    return data.table
      .filter((row) => !playing.has(row.playerId))
      .filter((row) => !knockout || !row.eliminated || later.has(row.playerId))
      .map((row) => row.name);
  };

  const left = data.matches.filter((match) => match.status === 'PLAYING').length;
  const roundPanel = (round: number) => (
    <section
      key={round}
      // La ronda recién emparejada entra con un fundido.
      className={`paper-panel album-sheet poker-panel${round === rounds[0] ? ' panel-in' : ''}`}
    >
      <header className="home-list-header">
        <h2>Ronda {round}</h2>
      </header>
      <ul className="board-results">
        {data.matches
          .filter((match) => match.tournamentRound === round)
          .map((match) => (
            <li key={match.id}>
              <DuelRow match={match} names={names} />
            </li>
          ))}
      </ul>
      {restingIn(round).length > 0 && (
        <p className="poker-note">
          {restingIn(round).length > 1 ? 'Descansan' : 'Descansa'} {restingIn(round).join(' y ')}
        </p>
      )}
    </section>
  );

  return (
    <BoardPeople league={board.league}>
      <section className="poker board board-ranking board-cup">
        <header className="board-game-head">
          <BackToTable />
          <GameArt name={data.gameName} size={60} />
          <div>
            <h1 className="m-0 poster-title">Torneo de {data.gameName}</h1>
            <p>
              {FORMATS[data.format]} ·{' '}
              {data.finished ? 'terminado' : data.round ? `ronda ${data.round}` : 'sin empezar'}
            </p>
          </div>
        </header>
        {!data.finished && rounds.slice(0, 1).map(roundPanel)}
        <section className="paper-panel album-sheet poker-panel">
          {!data.finished && (
            <header className="home-list-header">
              <h2>Clasificación</h2>
            </header>
          )}
          {data.finished && data.table.length > 0 && (
            <>
              <p className="marker-ink board-result-headline">
                {winners.length > 1 ? 'Ganan' : 'Gana'} {leadersText(winners)}
              </p>
              <RosterPodium
                label="Podio del torneo"
                places={podium.map(({ place, tied, tied: [row] }) => ({
                  playerId: row.playerId,
                  place,
                  tied,
                  name: row.name,
                  // Con un descanso de por medio, los mismos puntos pueden salir de otras victorias.
                  value: tied.some((other) => other.wins !== row.wins)
                    ? pointsLabel(row.points)
                    : `${pointsLabel(row.points)} · ${row.wins} ${row.wins === 1 ? 'victoria' : 'victorias'}`,
                }))}
              />
            </>
          )}
          <div className="poker-table-scroll">
            <table className="poker-table board-ranking-table">
              <thead>
                <tr>
                  <th scope="col">Jugador</th>
                  <th scope="col">Puntos</th>
                  <th scope="col" className="is-count">
                    <abbr title="Ganadas">G</abbr>
                  </th>
                  {draws && (
                    <th scope="col" className="is-count">
                      <abbr title="Empates">E</abbr>
                    </th>
                  )}
                  <th scope="col" className="is-count">
                    <abbr title="Perdidas">P</abbr>
                  </th>
                </tr>
              </thead>
              <tbody ref={tableBody}>
                {data.table.map((row, index) => (
                  <tr
                    key={row.playerId}
                    data-flip-key={row.playerId}
                    className={row.eliminated ? 'is-out' : undefined}
                  >
                    <th scope="row">
                      <span className="poker-player">
                        <PlaceBadge place={ranks[index]} />
                        <RosterAvatar
                          playerId={row.playerId}
                          name={row.name}
                          size={28}
                          zoomable
                          named
                        />
                        <RosterName
                          playerId={row.playerId}
                          name={row.name}
                          className="poker-stats-name"
                        />
                      </span>
                    </th>
                    <td className="poker-strong">
                      <AnimatedNumber
                        value={row.points}
                        format={(n) => String(Math.round(n * 100) / 100)}
                      />
                    </td>
                    <td>
                      <AnimatedNumber value={row.wins} />
                    </td>
                    {draws && (
                      <td>
                        <AnimatedNumber value={row.draws} />
                      </td>
                    )}
                    <td>
                      <AnimatedNumber value={row.losses} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!knockout && <p className="poker-note">Ganar, 3 puntos; empatar, 1.</p>}
          {data.roundOpen && left > 0 && (
            <p className="poker-note" role="status">
              {left === 1 ? 'Falta 1 partida' : `Faltan ${left} partidas`} para la ronda{' '}
              {data.round + 1}
            </p>
          )}
          {!data.finished && !data.roundOpen && tied && (
            <>
              <p className="poker-note">
                {tied.sides.map((side) => sideName(side, names)).join(' y ')} han empatado: corrige
                el resultado para que pase uno.
              </p>
              {canFix && (
                <Link className="glass-btn primary-btn" to={`/partida?m=${tied.id}`}>
                  Corregir resultado
                </Link>
              )}
            </>
          )}
          {!data.finished && !data.roundOpen && !tied && (
            <button
              type="button"
              className="glass-btn primary-btn"
              disabled={board.busy}
              onClick={() => void next()}
            >
              Emparejar la ronda {data.round + 1}
            </button>
          )}
        </section>

        {(data.finished ? rounds : rounds.slice(1)).map(roundPanel)}
        {board.league.admin && (
          <button
            type="button"
            className="board-quiet-danger"
            disabled={board.busy}
            onClick={() => void cancel()}
          >
            Cancelar torneo
          </button>
        )}
      </section>
    </BoardPeople>
  );
}
