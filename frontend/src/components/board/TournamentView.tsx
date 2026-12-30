import { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AnimatedNumber from '../AnimatedNumber';
import PaperLoading from '../PaperLoading';
import LeagueUnavailable from '../LeagueUnavailable';
import { Trash2 } from 'lucide-react';
import BoardFelt from './BoardFelt';
import MatchMenu from './MatchMenu';
import { boardMatchLink } from './boardRoutes';
import { leadersText, nameMap, pointsLabel, sideName } from './boardFormat';
import { RosterAvatar, RosterName } from '../RosterFaces';
import { PlaceBadge } from '../PlaceBadge';
import DuelRow from './DuelRow';
import RosterPodium from '../RosterPodium';
import { useBoardLeague } from '../../hooks/useBoardLeague';
import { useFlip } from '../../hooks/useFlip';
import {
  cancelTournament,
  fetchTournament,
  nextTournamentRound,
  type BoardLeague,
} from '../../services/endpoints/board';
import { queryKeys } from '../../services/queryKeys';
import { LIVE_OFFLINE_POLL_MS, useLivePollInterval } from '../../services/socketStatus';
import { celebrate } from '../../utils/celebrate';
import { confirmAction } from '../../utils/confirmAction';

const FORMATS = { SWISS: 'Suizo', LEAGUE: 'Liguilla', KNOCKOUT: 'Eliminatoria' } as const;

/** Torneo de una quedada: emparejamientos de cada ronda, clasificación 3-1-0 y pasar de ronda. */
export default function TournamentView({
  board,
  league,
  nightId,
}: {
  board: ReturnType<typeof useBoardLeague>;
  league: BoardLeague;
  nightId: string;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const names = useMemo(() => nameMap(league.players), [league.players]);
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

  if (tournament.isPending) return <PaperLoading label="Cargando el torneo" />;
  if (!tournament.data)
    return <LeagueUnavailable error={tournament.error} onRetry={() => tournament.refetch()} />;
  const data = tournament.data;
  const rounds = [...new Set(data.matches.map((match) => match.tournamentRound ?? 0))].sort(
    (a, b) => b - a,
  );

  const next = async () => {
    const result = await board.run(
      () => nextTournamentRound(league.id, data.nightId, data.round + 1),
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
      await cancelTournament(league.id, data.nightId);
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
  const { admin, myPlayerId, tonight } = league;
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

  /** La partida que le toca a quien mira. */
  const mine = data.matches.find(
    (match) =>
      match.status === 'PLAYING' &&
      match.sides.some((side) => side.playerIds.includes(myPlayerId ?? -1)),
  );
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
    <div className="board-ranking board-cup">
      <BoardFelt
        heading={`Torneo de ${data.gameName}`}
        game={data.gameName}
        corner={
          league.admin && (
            <MatchMenu
              title={`Torneo de ${data.gameName}`}
              busy={board.busy}
              actions={[
                {
                  label: 'Cancelar torneo',
                  icon: <Trash2 size={20} aria-hidden="true" />,
                  onSelect: () => void cancel(),
                  danger: true,
                },
              ]}
            />
          )
        }
        facts={[
          { label: 'Ronda', value: data.round || '–' },
          data.finished
            ? { label: 'Jugadores', value: data.table.length }
            : { label: 'Por jugar', value: left },
        ]}
      >
        {data.finished ? (
          <p className="marker-ink poker-state">
            {winners.length > 1 ? 'Ganan' : 'Gana'} {leadersText(winners)}
          </p>
        ) : mine ? (
          <Link className="board-next-duel" to={boardMatchLink(mine.id)}>
            <span className="board-next-duel-faces">
              {mine.sides.map((side) => (
                <span key={side.id}>
                  <span className="board-score-faces">
                    {side.playerIds.map((id) => (
                      <RosterAvatar key={id} playerId={id} name={names.get(id) ?? '?'} size={48} />
                    ))}
                  </span>
                  <span className="board-pad-name">{sideName(side, names)}</span>
                </span>
              ))}
            </span>
            <span className="glass-btn primary-btn">Jugar mi partida</span>
          </Link>
        ) : (
          <p className="marker-ink poker-state">{FORMATS[data.format]}</p>
        )}
        {!data.finished && !data.roundOpen && !tied && (
          <div className="poker-next-actions">
            <button
              type="button"
              className="glass-btn primary-btn"
              disabled={board.busy}
              onClick={() => void next()}
            >
              Emparejar la ronda {data.round + 1}
            </button>
          </div>
        )}
      </BoardFelt>
      {!data.finished && rounds.slice(0, 1).map(roundPanel)}
      <section className="paper-panel album-sheet poker-panel">
        {!data.finished && (
          <header className="home-list-header">
            <h2>Clasificación</h2>
          </header>
        )}
        {data.finished && data.table.length > 0 && (
          <>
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
        {!data.finished && !data.roundOpen && tied && (
          <>
            <p className="poker-note">
              {tied.sides.map((side) => sideName(side, names)).join(' y ')} han empatado: corrige el
              resultado para que pase uno.
            </p>
            {canFix && (
              <Link className="glass-btn primary-btn" to={boardMatchLink(tied.id)}>
                Corregir resultado
              </Link>
            )}
          </>
        )}
      </section>

      {(data.finished ? rounds : rounds.slice(1)).map(roundPanel)}
    </div>
  );
}
