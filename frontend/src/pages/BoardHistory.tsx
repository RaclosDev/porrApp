import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Share2, Swords } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import EmptyState from '../components/EmptyState';
import LeagueUnavailable from '../components/LeagueUnavailable';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import { PlaceBadge } from '../components/PlaceBadge';
import RosterPodium from '../components/RosterPodium';
import { RosterAvatar, RosterName } from '../components/RosterFaces';
import SelectMenu from '../components/SelectMenu';
import { nightCard } from '../components/board/boardCards';
import { formatDay, nameMap, pointsLabel, winnerText } from '../components/board/boardFormat';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import { boardMatchLink, boardTable, boardTournamentLink } from '../components/board/boardRoutes';
import GameArt from '../components/board/GameArt';
import { shareResult } from '../components/board/shareCard';
import WinnerFaces from '../components/board/WinnerFaces';
import { shortDate } from '../components/poker/pokerFormat';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { useKeptChoice } from '../hooks/useKeptChoice';
import { useSlideDirection } from '../hooks/useSlideDirection';
import type { NightHistory } from '../services/endpoints/board';
import { boardHistoryQuery } from '../services/leagueScreenQueries';
import { ignoreDoubleTap } from '../utils/ignoreDoubleTap';

/** Lo que se elige en el menú para traer noches más antiguas. */
const OLDER = 'older';

const nightLabel = (night: NightHistory) =>
  night.title ? `${night.title} · ${shortDate(night.playedOn)}` : shortDate(night.playedOn);

/**
 * Histórico de una liga de juegos, como el de torneos del póker: una noche cada vez, con sus cifras, su
 * podio, la tabla de puntos y las partidas que se jugaron.
 */
export default function BoardHistory({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const names = useMemo(() => nameMap(board.league?.players ?? []), [board.league?.players]);
  const history = useInfiniteQuery(boardHistoryQuery(board.id));
  const [selected, select] = useKeptChoice('boardNight', leagueId);
  // Orden cronológico, como las jornadas: «anterior» lleva a la noche más antigua.
  const ordered = (history.data?.pages.flatMap((page) => page.nights) ?? []).reverse();
  const found = ordered.findIndex((night) => String(night.id) === selected);
  // Se abre la última con algo terminado: la de ahora mismo está en la Mesa.
  const latest = ordered.map((night) => night.scores.length > 0).lastIndexOf(true);
  const index = found !== -1 ? found : latest !== -1 ? latest : ordered.length - 1;
  // Por la fecha y no por la posición: al traer noches antiguas la que se ve no ha cambiado.
  const slide = useSlideDirection(index - ordered.length);

  if (board.query.isPending || history.isPending)
    return <PaperLoading label="Cargando el histórico" />;
  if (!board.league)
    return <LeagueUnavailable error={board.query.error} onRetry={() => board.query.refetch()} />;
  if (!history.data)
    return <LeagueUnavailable error={history.error} onRetry={() => history.refetch()} />;
  const league = board.league;
  const night = ordered[index];

  /** La anterior; si no está aún, se traen más y se abre la primera que llega. */
  const goBack = async () => {
    if (index > 0) return select(String(ordered[index - 1].id));
    const { data, isFetchNextPageError } = await history.fetchNextPage();
    const next = isFetchNextPageError ? undefined : data?.pages.at(-1)?.nights[0];
    if (next) select(String(next.id));
  };

  return (
    <BoardPeople league={league}>
      <section className="poker board board-history">
        <h1 className="sr-only">Histórico</h1>
        <section className="paper-panel album-sheet poker-panel">
          <h2>Histórico de noches</h2>
          {!night ? (
            <EmptyState
              icon="history"
              title="Aún no hay noches jugadas"
              action={{ to: boardTable, label: 'Ir a la mesa' }}
            >
              Aquí queda cada noche con su podio y sus partidas.
            </EmptyState>
          ) : (
            <>
              <div className="md-round-bar poker-round-bar">
                <button
                  type="button"
                  className="glass-btn md-round-step"
                  onClick={() => void goBack()}
                  disabled={(index === 0 && !history.hasNextPage) || history.isFetchingNextPage}
                  aria-label="Noche anterior"
                >
                  <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
                </button>
                <SelectMenu
                  className="md-round-select"
                  label="Seleccionar noche"
                  value={String(night.id)}
                  onChange={(next) =>
                    next === OLDER ? void history.fetchNextPage() : select(next)
                  }
                  items={[
                    ...(history.hasNextPage
                      ? [{ value: OLDER, label: 'Cargar noches anteriores' }]
                      : []),
                    ...ordered.map((item) => ({ value: String(item.id), label: nightLabel(item) })),
                  ]}
                />
                <button
                  type="button"
                  className="glass-btn md-round-step"
                  onClick={() => select(String(ordered[index + 1].id))}
                  disabled={index === ordered.length - 1}
                  aria-label="Noche siguiente"
                >
                  <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
              {history.isFetchNextPageError && (
                <LoadError
                  message="No se pudieron cargar las noches anteriores."
                  retrying={history.isFetchingNextPage}
                  onRetry={() => history.fetchNextPage()}
                />
              )}
              <Night
                key={night.id}
                night={night}
                leagueName={league.name}
                names={names}
                slide={slide}
              />
            </>
          )}
        </section>
      </section>
    </BoardPeople>
  );
}

function Night({
  night,
  leagueName,
  names,
  slide,
}: {
  night: NightHistory;
  leagueName: string;
  names: Map<number, string>;
  slide: string;
}) {
  // Con los mismos puntos se comparte puesto: ganan la noche los dos.
  const places = night.scores.map(
    (score) => night.scores.findIndex((other) => other.leaguePoints === score.leaguePoints) + 1,
  );
  const podium = [1, 2, 3]
    .map((place) => ({ place, tied: night.scores.filter((_, index) => places[index] === place) }))
    .filter(({ tied }) => tied.length > 0 && tied[0].leaguePoints > 0);
  const players = new Set(
    night.matches.flatMap((match) => match.sides.flatMap((side) => side.playerIds)),
  );
  return (
    <>
      <dl className={`poker-history-facts ${slide}`}>
        <div>
          <dt>Jugadores</dt>
          <dd>{players.size}</dd>
        </div>
        <div>
          <dt>Partidas</dt>
          <dd>{night.matches.length}</dd>
        </div>
        <div>
          <dt>Juegos</dt>
          <dd>{new Set(night.matches.map((match) => match.gameId)).size}</dd>
        </div>
      </dl>
      {(night.scores.length > 0 || night.format) && (
        <div className="poker-actions poker-history-actions">
          {night.format && (
            <Link
              className="glass-btn poker-history-payments-btn"
              to={boardTournamentLink(night.id)}
            >
              <Swords size={20} aria-hidden="true" />
              <span>Ver el torneo</span>
            </Link>
          )}
          {night.scores.length > 0 && (
            <button
              type="button"
              className={`glass-btn ${night.format ? 'poker-history-icon-btn' : 'poker-history-payments-btn'}`}
              aria-label="Compartir la noche"
              title="Compartir la noche"
              onClick={(event) => {
                // Sin menú del sistema, el segundo toque descargaría otra vez la imagen.
                ignoreDoubleTap(event);
                void shareResult(nightCard(leagueName, night));
              }}
            >
              <Share2 size={20} aria-hidden="true" />
              {!night.format && <span>Compartir la noche</span>}
            </button>
          )}
        </div>
      )}
      {podium.length > 0 && (
        <RosterPodium
          label="Podio de la noche"
          places={podium.map(({ place, tied, tied: [score] }) => ({
            playerId: score.playerId,
            place,
            tied,
            name: score.name,
            value: tied.some((other) => other.wins !== score.wins)
              ? pointsLabel(score.leaguePoints)
              : `${pointsLabel(score.leaguePoints)} · ${score.wins} ${score.wins === 1 ? 'victoria' : 'victorias'}`,
          }))}
        />
      )}
      {night.scores.length > 0 && (
        <div className={`poker-table-scroll ${slide}`}>
          <table
            className="poker-table poker-results-table"
            aria-label={`Puntos del ${formatDay(night.playedOn)}`}
          >
            <thead>
              <tr>
                <th scope="col">Puesto</th>
                <th scope="col">Jugador</th>
                <th scope="col">Puntos</th>
                <th scope="col">Victorias</th>
              </tr>
            </thead>
            <tbody>
              {night.scores.map((score, index) => (
                <tr key={score.playerId}>
                  <td>
                    <PlaceBadge place={places[index]} />
                  </td>
                  <th scope="row">
                    <span className="poker-player">
                      <RosterAvatar
                        playerId={score.playerId}
                        name={score.name}
                        size={28}
                        zoomable
                      />
                      <RosterName playerId={score.playerId} name={score.name} />
                    </span>
                  </th>
                  <td className="poker-strong">{score.leaguePoints}</td>
                  <td>{score.wins}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="board-history-title">Partidas</h3>
      <ul className={`board-results ${slide}`}>
        {night.matches.map((match) => {
          const first =
            match.status !== 'FINISHED'
              ? []
              : match.sides
                  .filter((side) => side.placement === 1)
                  .flatMap((side) => side.playerIds);
          return (
            <li key={match.id}>
              <Link to={boardMatchLink(match.id)} className="board-result-row">
                <GameArt name={match.gameName} />
                <span>
                  <strong>{match.gameName}</strong>
                  <small>{winnerText(match, names)}</small>
                </span>
                <WinnerFaces ids={first} names={names} />
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
