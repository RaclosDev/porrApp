import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import PaperLoading from '../components/PaperLoading';
import TrackerUnavailable from '../components/tracker/TrackerUnavailable';
import { nameMap, winnerText } from '../components/board/boardFormat';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { fetchPlayerProfile } from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';

/** Ficha de un jugador: totales, rachas, cada juego con su Elo, cara a cara y estadísticas de los datos extra. */
export default function BoardPlayer({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const [params] = useSearchParams();
  const playerId = Number(params.get('id'));
  const names = useMemo(() => nameMap(board.league?.players ?? []), [board.league?.players]);
  const profile = useQuery({
    queryKey: queryKeys.boardPlayer(board.id, playerId),
    queryFn: () => fetchPlayerProfile(board.id, playerId),
    enabled: Number.isFinite(playerId) && playerId > 0,
    retry: false,
  });

  if (board.query.isPending || profile.isPending) return <PaperLoading label="Cargando la ficha" />;
  if (!profile.data) return <TrackerUnavailable error={profile.error} />;
  const data = profile.data;
  const nemesis = [...data.rivals]
    .filter((rival) => rival.behind > rival.ahead)
    .sort((a, b) => b.behind - a.behind)[0];
  const victim = [...data.rivals]
    .filter((rival) => rival.ahead > rival.behind)
    .sort((a, b) => b.ahead - a.ahead)[0];

  return (
    <section className="view-section active create-league tracker board">
      <header className="create-league-header tracker-head">
        <div>
          <h1 className="m-0 poster-title text-[1.8rem] text-[var(--text-main)]">{data.name}</h1>
          <p className="create-league-progress">{board.league?.name}</p>
        </div>
        <Link to="/ranking" className="glass-btn create-league-small-btn">
          Ranking
        </Link>
      </header>

      <section className="paper-panel album-sheet tracker-section">
        <dl className="board-stats">
          <div>
            <dt>Partidas</dt>
            <dd>{data.played}</dd>
          </div>
          <div>
            <dt>Ganadas</dt>
            <dd>{data.wins}</dd>
          </div>
          <div>
            <dt>Puntos de liga</dt>
            <dd>{data.leaguePoints}</dd>
          </div>
          <div>
            <dt>Mejor racha</dt>
            <dd>{data.bestStreak}</dd>
          </div>
        </dl>
        {(nemesis || victim) && (
          <p className="tracker-note">
            {nemesis && (
              <>
                Su némesis: <strong>{nemesis.name}</strong> (le gana {nemesis.behind} de{' '}
                {nemesis.together}).{' '}
              </>
            )}
            {victim && (
              <>
                Su víctima favorita: <strong>{victim.name}</strong> ({victim.ahead} de{' '}
                {victim.together}).
              </>
            )}
          </p>
        )}
      </section>

      {data.games.length > 0 && (
        <section
          className="paper-panel album-sheet tracker-section"
          aria-labelledby="board-player-games"
        >
          <h2 id="board-player-games" className="tracker-heading">
            Por juego
          </h2>
          <table className="tracker-table">
            <thead>
              <tr>
                <th scope="col">Juego</th>
                <th scope="col" className="is-num">
                  PJ
                </th>
                <th scope="col" className="is-num">
                  G
                </th>
                <th scope="col" className="is-num">
                  Elo
                </th>
                <th scope="col" className="is-num">
                  Récord
                </th>
              </tr>
            </thead>
            <tbody>
              {data.games.map((game) => (
                <tr key={game.gameId}>
                  <th scope="row">{game.name}</th>
                  <td className="is-num">{game.played}</td>
                  <td className="is-num">{game.wins}</td>
                  <td className="is-num">{game.rating}</td>
                  <td className="is-num">{game.bestTotal ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {data.rivals.length > 0 && (
        <section
          className="paper-panel album-sheet tracker-section"
          aria-labelledby="board-player-rivals"
        >
          <h2 id="board-player-rivals" className="tracker-heading">
            Cara a cara
          </h2>
          <ul className="board-match-list">
            {data.rivals.map((rival) => (
              <li key={rival.playerId}>
                <Link to={`/jugador?id=${rival.playerId}`} className="create-league-link">
                  {rival.name}
                </Link>{' '}
                · {rival.together} juntos · por delante {rival.ahead}, por detrás {rival.behind}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.fieldStats.length > 0 && (
        <section
          className="paper-panel album-sheet tracker-section"
          aria-labelledby="board-player-fields"
        >
          <h2 id="board-player-fields" className="tracker-heading">
            Con qué gana
          </h2>
          <ul className="board-match-list">
            {data.fieldStats.map((stat) => (
              <li key={`${stat.gameId}-${stat.field}-${stat.value}`}>
                {stat.gameName} · {stat.field}:{' '}
                <strong>{stat.value === 'true' ? 'sí' : stat.value}</strong> · {stat.wins} de{' '}
                {stat.played} ganadas ({Math.round((stat.wins * 100) / stat.played)} %)
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.recent.length > 0 && (
        <section
          className="paper-panel album-sheet tracker-section"
          aria-labelledby="board-player-recent"
        >
          <h2 id="board-player-recent" className="tracker-heading">
            Últimas partidas
          </h2>
          <ul className="board-match-list">
            {data.recent.map((match) => (
              <li key={match.id}>
                <Link to={`/partida?m=${match.id}`}>
                  <strong>{match.gameName}</strong> · {winnerText(match, names)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
