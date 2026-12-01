import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import PaperLoading from '../components/PaperLoading';
import TrackerUnavailable from '../components/tracker/TrackerUnavailable';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { fetchStandings } from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';

/** Racha corta para que quepa la columna: «3 G» son tres ganadas seguidas; «2 P», dos sin ganar. */
const streakText = (streak: number) =>
  streak > 0 ? `${streak} G` : streak < 0 ? `${-streak} P` : '–';

/**
 * Ranking de una liga de juegos: puntos de liga de la temporada (como el póker) con partidas, victorias
 * y rating tipo Elo; por juego, el mismo ranking dentro de ese juego. Solo sale quien ha jugado.
 */
export default function BoardRanking({ leagueId }: { leagueId: string | null }) {
  const board = useBoardLeague(leagueId);
  const [gameId, setGameId] = useState<number | null>(null);
  const [season, setSeason] = useState<string | undefined>(undefined);
  const standings = useQuery({
    queryKey: queryKeys.boardStandings(board.id, gameId, season),
    queryFn: () => fetchStandings(board.id, gameId, season),
    enabled: board.id !== '',
    placeholderData: keepPreviousData,
  });

  if (board.query.isPending || standings.isPending)
    return <PaperLoading label="Cargando el ranking" />;
  if (!board.league) return <TrackerUnavailable error={board.query.error} />;
  if (!standings.data) return <TrackerUnavailable error={standings.error} />;
  const data = standings.data;
  const games = data.games;

  return (
    <section className="view-section active create-league tracker board">
      <header className="create-league-header tracker-head">
        <div>
          <h1 className="m-0 poster-title text-[1.8rem] text-[var(--text-main)]">Ranking</h1>
          <p className="create-league-progress">{board.league.name}</p>
        </div>
        <label className="board-label board-inline">
          <span className="sr-only">Temporada</span>
          <select
            className="glass-input"
            value={data.season}
            onChange={(event) => setSeason(event.target.value)}
          >
            {data.seasons.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
            <option value="all">Siempre</option>
          </select>
        </label>
      </header>

      {games.length > 0 && (
        <div className="board-chips board-scroll" role="radiogroup" aria-label="Juego">
          <button
            type="button"
            role="radio"
            aria-checked={gameId === null}
            className={`board-chip${gameId === null ? ' is-on' : ''}`}
            onClick={() => setGameId(null)}
          >
            General
          </button>
          {games.map((game) => (
            <button
              key={game.gameId}
              type="button"
              role="radio"
              aria-checked={gameId === game.gameId}
              className={`board-chip${gameId === game.gameId ? ' is-on' : ''}`}
              onClick={() => setGameId(game.gameId)}
            >
              {game.name} <span className="board-chip-sub">{game.played}</span>
            </button>
          ))}
        </div>
      )}

      <section className="paper-panel album-sheet tracker-section">
        {data.rows.length === 0 ? (
          <p className="tracker-note">Aún no hay partidas terminadas en esta temporada.</p>
        ) : (
          <div className="tracker-table-wrap">
            <table className="tracker-table board-ranking">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Jugador</th>
                  <th scope="col" className="is-num">
                    Pts
                  </th>
                  <th scope="col" className="is-num" title="Partidas jugadas">
                    PJ
                  </th>
                  <th scope="col" className="is-num" title="Partidas ganadas">
                    G
                  </th>
                  <th scope="col" className="is-num">
                    %
                  </th>
                  <th
                    scope="col"
                    className="is-num"
                    title="Rating tipo Elo: ganar a más gente cuenta más"
                  >
                    Elo
                  </th>
                  <th
                    scope="col"
                    className="is-num"
                    title="G: ganadas seguidas · P: seguidas sin ganar"
                  >
                    Racha
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, index) => {
                  const rank =
                    index > 0 && data.rows[index - 1].leaguePoints === row.leaguePoints
                      ? undefined
                      : index + 1;
                  return (
                    <tr key={row.playerId} className={index === 0 ? 'is-leader' : undefined}>
                      <td>{rank ?? ''}</td>
                      <th scope="row">
                        <Link to={`/jugador?id=${row.playerId}`} className="create-league-link">
                          {row.name}
                        </Link>
                      </th>
                      <td className="is-num">{row.leaguePoints}</td>
                      <td className="is-num">{row.played}</td>
                      <td className="is-num">{row.wins}</td>
                      <td className="is-num">{Math.round(row.winRate)}</td>
                      <td className="is-num">{row.rating}</td>
                      <td className="is-num">{streakText(row.streak)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="tracker-note">
          Puntos de liga por puesto en cada partida (por defecto 1.º 3, 2.º 1). El Elo cuenta a
          quién ganas: ganar a cinco vale más que ganar a uno.
        </p>
      </section>

      {gameId === null && games.length > 0 && (
        <section
          className="paper-panel album-sheet tracker-section"
          aria-labelledby="board-games-title"
        >
          <h2 id="board-games-title" className="tracker-heading">
            Por juego
          </h2>
          <ul className="board-match-list">
            {games.map((game) => (
              <li key={game.gameId}>
                <button
                  type="button"
                  className="create-league-link"
                  onClick={() => setGameId(game.gameId)}
                >
                  <strong>{game.name}</strong>
                </button>{' '}
                · {game.played} {game.played === 1 ? 'partida' : 'partidas'}
                {game.leaderName ? ` · manda ${game.leaderName}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
