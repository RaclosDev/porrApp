import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import PaperLoading from '../components/PaperLoading';
import SelectMenu from '../components/SelectMenu';
import TrackerUnavailable from '../components/tracker/TrackerUnavailable';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import { pointsLabel } from '../components/board/boardFormat';
import PokerEmpty from '../components/poker/PokerEmpty';
import { PokerAvatar } from '../components/poker/PokerFaces';
import { PlaceBadge } from '../components/poker/PokerHistory';
import { PokerPlayerName } from '../components/poker/PokerPlayerCard';
import PokerPodium from '../components/poker/PokerPodium';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { useFlip } from '../hooks/useFlip';
import { fetchStandings, type RankingMode } from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';

const ALL_GAMES = '';

const MODES: { value: RankingMode; label: string }[] = [
  { value: 'TOTAL', label: 'Por puntos' },
  { value: 'AVERAGE', label: 'Media por partida' },
  { value: 'BEST', label: 'Mejores 5 noches' },
];

const decimal = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * Ranking de una liga de juegos: los puntos de la temporada, con el podio en cromos y la tabla debajo,
 * como en el póker. Se puede mirar un solo juego y ordenar por puntos, por la media de cada partida
 * (para quien falta a menudo) o por las mejores noches. Solo sale quien ha terminado alguna partida.
 */
export default function BoardRanking({ leagueId }: { leagueId: string | null }) {
  const board = useBoardLeague(leagueId);
  const [gameId, setGameId] = useState<number | null>(null);
  const [season, setSeason] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<RankingMode>('TOTAL');
  const standings = useQuery({
    queryKey: queryKeys.boardStandings(board.id, gameId, season, mode),
    queryFn: () => fetchStandings(board.id, gameId, season, mode),
    enabled: board.id !== '',
    placeholderData: keepPreviousData,
  });

  // Al cambiar juego, temporada u orden, las filas se deslizan a su nuevo puesto.
  const bodyRef = useFlip<HTMLTableSectionElement>(
    standings.data?.rows.map((row) => row.playerId).join(',') ?? '',
  );

  if (board.query.isPending || standings.isPending)
    return <PaperLoading label="Cargando el ranking" />;
  if (!board.league) return <TrackerUnavailable error={board.query.error} />;
  if (!standings.data) return <TrackerUnavailable error={standings.error} />;
  const data = standings.data;
  const game = data.games.find((item) => item.gameId === gameId);
  const matches = game ? game.played : data.games.reduce((sum, item) => sum + item.played, 0);
  const byAverage = data.mode === 'AVERAGE';
  // Empatados a puntos (o a media), victorias y partidas comparten puesto.
  const ranks = data.rows.map((row, index, rows) => {
    const first = rows.findIndex(
      (other) =>
        (byAverage
          ? other.average === row.average && other.qualified === row.qualified
          : other.leaguePoints === row.leaguePoints) &&
        other.wins === row.wins &&
        other.played === row.played,
    );
    return (first >= 0 ? first : index) + 1;
  });
  const podium = data.rows.filter((row) => row.qualified).slice(0, 3);
  const waiting = data.rows.filter((row) => !row.qualified).length;

  return (
    <BoardPeople league={board.league} gameId={gameId}>
      <section className="poker board-ranking">
        <section className="paper-panel album-sheet poker-panel">
          <div className="poker-section-head">
            <h2>Ranking</h2>
            <div className="board-ranking-filters">
              {data.games.length > 1 && (
                <SelectMenu
                  className="glass-input"
                  label="Juego"
                  value={gameId === null ? ALL_GAMES : String(gameId)}
                  onChange={(next) => setGameId(next === ALL_GAMES ? null : Number(next))}
                  items={[
                    { value: ALL_GAMES, label: 'Todos los juegos' },
                    ...data.games.map((item) => ({
                      value: String(item.gameId),
                      label: item.name,
                    })),
                  ]}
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
            <PokerEmpty
              icon="stats"
              title="Sin ranking todavía"
              action={{ to: '/partida', label: 'Nueva partida' }}
            >
              Con la primera partida terminada verás aquí quién va ganando la temporada.
            </PokerEmpty>
          ) : (
            <>
              <p className="poker-note">
                {matches} {matches === 1 ? 'partida terminada' : 'partidas terminadas'} ·{' '}
                {data.rows.length} {data.rows.length === 1 ? 'jugador' : 'jugadores'}
              </p>
              <div className="board-ranking-order">
                <SelectMenu
                  className="glass-input"
                  label="Orden del ranking"
                  value={mode}
                  onChange={(next) => setMode(next as RankingMode)}
                  items={MODES}
                />
              </div>
              <PokerPodium
                label={game ? `Podio de ${game.name}` : 'Podio de la liga por puntos'}
                places={podium.map((row) => ({
                  playerId: row.playerId,
                  place: ranks[data.rows.indexOf(row)],
                  name: row.name,
                  value: byAverage
                    ? `${decimal.format(row.average)} de media · ${row.played} ${row.played === 1 ? 'partida' : 'partidas'}`
                    : `${pointsLabel(row.leaguePoints)} · ${row.wins} ${row.wins === 1 ? 'victoria' : 'victorias'}`,
                }))}
              />
              <div className="poker-table-scroll">
                <table className="poker-table board-ranking-table">
                  <thead>
                    <tr>
                      <th scope="col">Jugador</th>
                      <th scope="col">{byAverage ? 'Media' : 'Puntos'}</th>
                      <th scope="col">Partidas</th>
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
                            <PokerAvatar
                              playerId={row.playerId}
                              name={row.name}
                              size={28}
                              zoomable
                            />
                            <PokerPlayerName
                              playerId={row.playerId}
                              name={row.name}
                              className="poker-stats-name"
                            />
                          </span>
                        </th>
                        <td className="poker-strong">
                          {byAverage ? decimal.format(row.average) : row.leaguePoints}
                        </td>
                        <td>{row.played}</td>
                        <td>{row.wins}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="poker-note">
                {data.mode === 'AVERAGE'
                  ? `Puntos de liga por partida jugada. Para tener puesto hacen falta ${data.minPlayed} ${data.minPlayed === 1 ? 'partida' : 'partidas'}${waiting > 0 ? `: ${waiting === 1 ? 'a 1 jugador le falta' : `a ${waiting} jugadores les falta`} jugar más` : ''}.`
                  : data.mode === 'BEST'
                    ? 'Solo cuentan las 5 mejores noches de cada uno: faltar un día no te hunde.'
                    : 'Cada juego reparte sus puntos de liga a su manera; lo normal son 3 al primero y 1 al segundo. A igualdad de puntos, va delante quien más victorias tiene.'}
              </p>
            </>
          )}
        </section>
      </section>
    </BoardPeople>
  );
}
