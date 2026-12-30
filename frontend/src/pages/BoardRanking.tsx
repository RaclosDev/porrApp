import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { boardNew } from '../components/board/boardRoutes';
import PaperLoading from '../components/PaperLoading';
import SelectMenu from '../components/SelectMenu';
import LeagueUnavailable from '../components/LeagueUnavailable';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import { podiumSteps, pointsLabel, standingRanks } from '../components/board/boardFormat';
import EmptyState from '../components/EmptyState';
import { RosterAvatar, RosterName } from '../components/RosterFaces';
import { PlaceBadge } from '../components/PlaceBadge';
import RosterPodium from '../components/RosterPodium';
import Tabs from '../components/Tabs';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { useFlip } from '../hooks/useFlip';
import { useKeptChoice } from '../hooks/useKeptChoice';
import { fetchStandings, type RankingMode } from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';

const ALL_GAMES = '';

const MODES: { id: RankingMode; label: string }[] = [
  { id: 'TOTAL', label: 'Puntos' },
  { id: 'AVERAGE', label: 'Media' },
  { id: 'BEST', label: '5 mejores' },
];

const decimal = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 1,
  // Los dos con los que se ordena: 2,31 y 2,33 no salen iguales en puestos distintos.
  maximumFractionDigits: 2,
});

/**
 * Ranking de una liga de juegos: los puntos de la temporada, con el podio en cromos y la tabla debajo,
 * como en el póker. Se puede mirar un solo juego y ordenar por puntos, por la media de cada partida
 * (para quien falta a menudo) o por las mejores noches. Solo sale quien ha terminado alguna partida.
 */
export default function BoardRanking({ leagueId }: { leagueId: string | null }) {
  const board = useBoardLeague(leagueId);
  const [chosenGame, setGame] = useKeptChoice('boardGame', leagueId);
  const [season, setSeason] = useKeptChoice('boardSeason', leagueId);
  const [chosenMode, setMode] = useKeptChoice('boardOrder', leagueId);
  // El juego elegido puede haberse borrado mientras tanto.
  const found = board.league?.games.find((item) => String(item.id) === chosenGame);
  const gameId = chosenGame && (found || !board.league) ? Number(chosenGame) : null;
  const mode = MODES.find((item) => item.id === chosenMode)?.id ?? 'TOTAL';
  const standings = useQuery({
    queryKey: queryKeys.boardStandings(board.id, gameId, season ?? undefined, mode),
    queryFn: () => fetchStandings(board.id, gameId, season ?? undefined, mode),
    enabled: board.id !== '',
    placeholderData: keepPreviousData,
  });

  // Al cambiar juego, temporada u orden, las filas se deslizan a su nuevo puesto.
  const bodyRef = useFlip<HTMLTableSectionElement>(
    standings.data?.rows.map((row) => row.playerId).join(',') ?? '',
  );

  if (board.query.isPending || standings.isPending)
    return <PaperLoading label="Cargando el ranking" />;
  if (!board.league)
    return <LeagueUnavailable error={board.query.error} onRetry={() => board.query.refetch()} />;
  if (!standings.data)
    return <LeagueUnavailable error={standings.error} onRetry={() => standings.refetch()} />;
  const data = standings.data;
  const game = data.games.find((item) => item.gameId === gameId);
  // El juego por el que se filtra sigue en el menú aunque no se jugara esa temporada: si no, no habría cómo quitarlo.
  const options = data.games.map((item) => ({ value: String(item.gameId), label: item.name }));
  if (!game && found) options.push({ value: String(found.id), label: found.name });
  const matches = game ? game.played : data.games.reduce((sum, item) => sum + item.played, 0);
  const byAverage = data.mode === 'AVERAGE';
  const ranks = standingRanks(data.rows, data.mode);

  return (
    <BoardPeople league={board.league} gameId={gameId}>
      <section className="poker board-ranking">
        <h1 className="sr-only">Ranking</h1>
        <section className="paper-panel album-sheet poker-panel">
          <div className="poker-section-head">
            <div>
              <h2>Ranking</h2>
              {data.rows.length > 0 && (
                <p className="poker-note">
                  {matches} {matches === 1 ? 'partida' : 'partidas'} · {data.rows.length}{' '}
                  {data.rows.length === 1 ? 'jugador' : 'jugadores'}
                </p>
              )}
            </div>
            <div className="board-ranking-filters">
              {(options.length > 1 || gameId !== null) && (
                <SelectMenu
                  className="glass-input"
                  label="Juego"
                  value={gameId === null ? ALL_GAMES : String(gameId)}
                  onChange={(next) => setGame(next === ALL_GAMES ? null : next)}
                  items={[{ value: ALL_GAMES, label: 'Todos' }, ...options]}
                />
              )}
              <SelectMenu
                className="glass-input"
                label="Temporada"
                value={data.season}
                onChange={setSeason}
                items={[
                  ...data.seasons.map((item) => ({ value: item, label: item })),
                  { value: 'all', label: 'Siempre' },
                ]}
              />
            </div>
          </div>
          {data.rows.length === 0 ? (
            <EmptyState
              icon="stats"
              title="Sin ranking todavía"
              action={{ to: boardNew, label: 'Nueva partida' }}
            >
              Con la primera partida entre dos o más verás aquí quién va ganando la temporada.
            </EmptyState>
          ) : (
            <>
              <div className="board-ranking-body">
                <RosterPodium
                  label={game ? `Podio de ${game.name}` : 'Podio de la liga por puntos'}
                  places={podiumSteps(data.rows, data.mode).map(({ place, tied, tied: [row] }) => ({
                    playerId: row.playerId,
                    place,
                    tied,
                    name: row.name,
                    value: byAverage
                      ? `${decimal.format(row.average)} de media · ${row.played} ${row.played === 1 ? 'partida' : 'partidas'}`
                      : `${pointsLabel(row.leaguePoints)} · ${row.wins} ${row.wins === 1 ? 'victoria' : 'victorias'}`,
                  }))}
                />
                <div className="board-ranking-list">
                  <Tabs
                    aria-label="Orden del ranking"
                    size="sm"
                    fill
                    items={MODES}
                    value={mode}
                    onChange={setMode}
                  />
                  <div className="poker-table-scroll">
                    <table className="poker-table board-ranking-table">
                      <thead>
                        <tr>
                          <th scope="col">Jugador</th>
                          <th scope="col">{byAverage ? 'Media' : 'Puntos'}</th>
                          <th scope="col" className="is-extra">
                            Partidas
                          </th>
                          <th scope="col">Victorias</th>
                        </tr>
                      </thead>
                      <tbody ref={bodyRef}>
                        {data.rows.map((row, index) => (
                          <tr
                            key={row.playerId}
                            data-flip-key={row.playerId}
                            className={row.qualified ? undefined : 'is-out'}
                          >
                            <th scope="row">
                              <span className="poker-player">
                                {row.qualified ? (
                                  <PlaceBadge place={ranks[index]} />
                                ) : (
                                  <span className="board-no-place" aria-label="Sin puesto todavía">
                                    –
                                  </span>
                                )}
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
                              {byAverage ? decimal.format(row.average) : row.leaguePoints}
                            </td>
                            <td className="is-extra">{row.played}</td>
                            <td>{row.wins}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              <p className="poker-note">
                {data.mode === 'AVERAGE'
                  ? `Media por partida. Puesto a partir de ${data.minPlayed} ${data.minPlayed === 1 ? 'partida' : 'partidas'}.`
                  : data.mode === 'BEST'
                    ? 'Cuentan las 5 mejores noches de cada uno.'
                    : 'A igualdad de puntos, más victorias.'}
              </p>
            </>
          )}
        </section>
      </section>
    </BoardPeople>
  );
}
