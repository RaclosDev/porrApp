import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import PaperLoading from '../components/PaperLoading';
import TrackerUnavailable from '../components/tracker/TrackerUnavailable';
import { nightCard } from '../components/board/boardCards';
import { formatDay, nameMap, winnerText } from '../components/board/boardFormat';
import { shareResult } from '../components/board/shareCard';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { fetchHistory } from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';

const FORMATS = { SWISS: 'Torneo suizo', LEAGUE: 'Liguilla', KNOCKOUT: 'Eliminatoria' } as const;

/** Historial: las quedadas de la más reciente a la más antigua, con sus partidas y el resumen de cada noche. */
export default function BoardHistory({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const names = useMemo(() => nameMap(board.league?.players ?? []), [board.league?.players]);
  const history = useInfiniteQuery({
    queryKey: queryKeys.boardHistory(board.id),
    queryFn: ({ pageParam }) => fetchHistory(board.id, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });

  if (board.query.isPending || history.isPending)
    return <PaperLoading label="Cargando el historial" />;
  if (!board.league) return <TrackerUnavailable error={board.query.error} />;
  if (!history.data) return <TrackerUnavailable error={history.error} />;
  const league = board.league;
  const nights = history.data.pages.flatMap((page) => page.nights);

  return (
    <section className="view-section active create-league tracker board">
      <header className="create-league-header tracker-head">
        <div>
          <h1 className="m-0 poster-title text-[1.8rem] text-[var(--text-main)]">Historial</h1>
          <p className="create-league-progress">{league.name}</p>
        </div>
      </header>

      {nights.length === 0 && (
        <section className="paper-panel album-sheet tracker-section">
          <p className="tracker-note">
            Aquí saldrá cada quedada con sus partidas en cuanto juguéis la primera.
          </p>
        </section>
      )}

      {nights.map((night) => (
        <section
          key={night.id}
          className="paper-panel album-sheet tracker-section board-night-history"
        >
          <div className="tracker-section-head">
            <div>
              <h2 className="tracker-heading">{night.title ?? formatDay(night.playedOn)}</h2>
              <p className="board-sheet-meta first-letter:uppercase">
                {night.title ? `${formatDay(night.playedOn)} · ` : ''}
                {night.format ? `${FORMATS[night.format]} · ` : ''}
                {night.matches.length} {night.matches.length === 1 ? 'partida' : 'partidas'}
              </p>
            </div>
            {night.scores.length > 0 && (
              <button
                type="button"
                className="glass-btn create-league-small-btn"
                onClick={() => void shareResult(nightCard(league.name, night))}
              >
                Compartir la noche
              </button>
            )}
          </div>
          {night.scores.length > 0 && (
            <ol className="board-night-scores">
              {night.scores.map((score, index) => (
                <li
                  key={score.playerId}
                  className={index === 0 && score.leaguePoints > 0 ? 'is-mvp' : undefined}
                >
                  <span>{score.name}</span>
                  <span className="board-points">
                    {score.leaguePoints} pts · {score.wins}/{score.played}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <ul className="board-match-list">
            {night.matches.map((match) => (
              <li key={match.id}>
                <Link to={`/partida?m=${match.id}`}>
                  <strong>{match.gameName}</strong> · {winnerText(match, names)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {history.hasNextPage && (
        <button
          type="button"
          className="glass-btn board-center"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? 'Cargando…' : 'Ver quedadas anteriores'}
        </button>
      )}
    </section>
  );
}
