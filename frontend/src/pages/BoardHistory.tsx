import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import LeagueUnavailable from '../components/LeagueUnavailable';
import GameArt from '../components/board/GameArt';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import { nightCard } from '../components/board/boardCards';
import { ignoreDoubleTap } from '../utils/ignoreDoubleTap';
import { BadgedAvatar } from '../components/poker/PokerBadges';
import EmptyState from '../components/EmptyState';
import { RosterAvatar, RosterName } from '../components/RosterFaces';
import {
  formatDay,
  nameMap,
  pointsLabel,
  signed,
  winnerText,
} from '../components/board/boardFormat';
import { shareResult } from '../components/board/shareCard';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { boardHistoryQuery } from '../services/leagueScreenQueries';

const FORMATS = { SWISS: 'Torneo suizo', LEAGUE: 'Liguilla', KNOCKOUT: 'Eliminatoria' } as const;

/** Historial: las quedadas de la más reciente a la más antigua, con sus partidas y el resumen de cada noche. */
export default function BoardHistory({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const names = useMemo(() => nameMap(board.league?.players ?? []), [board.league?.players]);
  const history = useInfiniteQuery(boardHistoryQuery(board.id));

  if (board.query.isPending || history.isPending)
    return <PaperLoading label="Cargando el historial" />;
  if (!board.league)
    return <LeagueUnavailable error={board.query.error} onRetry={() => board.query.refetch()} />;
  if (!history.data)
    return <LeagueUnavailable error={history.error} onRetry={() => history.refetch()} />;
  const league = board.league;
  const nights = history.data.pages.flatMap((page) => page.nights);

  return (
    <BoardPeople league={league}>
      <section className="poker board board-history">
        <h1 className="sr-only">Historial</h1>
        {nights.length === 0 && (
          <section className="paper-panel album-sheet poker-panel">
            <h2>Historial</h2>
            <EmptyState
              icon="history"
              title="Sin quedadas todavía"
              action={{ to: '/partida', label: 'Nueva partida' }}
            >
              Aquí saldrá cada noche con sus partidas y quién la ganó.
            </EmptyState>
          </section>
        )}

        {nights.map((night) => {
          const best = night.scores[0];
          const open = night.matches.filter((match) => match.status === 'PLAYING').length;
          const done = night.matches.length - open;
          const winners =
            best && best.leaguePoints > 0
              ? night.scores.filter((score) => score.leaguePoints === best.leaguePoints)
              : [];
          return (
            <section key={night.id} className="paper-panel album-sheet poker-panel">
              <header className="home-list-header">
                <h2 className="first-letter:uppercase">
                  {night.title ?? formatDay(night.playedOn)}
                </h2>
                {night.scores.length > 0 && (
                  <button
                    type="button"
                    className="home-link-btn"
                    onClick={(event) => {
                      // Sin menú del sistema, el segundo toque descargaría otra vez la imagen.
                      ignoreDoubleTap(event);
                      void shareResult(nightCard(league.name, night));
                    }}
                  >
                    Compartir la noche
                  </button>
                )}
              </header>
              <p className="poker-note first-letter:uppercase">
                {night.title ? `${formatDay(night.playedOn)} · ` : ''}
                {night.format && (
                  <>
                    <Link className="underline" to={`/torneo?n=${night.id}`}>
                      {FORMATS[night.format]}
                    </Link>
                    {' · '}
                  </>
                )}
                {done} {done === 1 ? 'partida' : 'partidas'}
                {open > 0 ? ` · ${open} en juego` : ''}
              </p>

              {winners.length > 0 && (
                <div className="poker-champion">
                  <span className="poker-champion-faces">
                    {winners.map((winner) => (
                      <BadgedAvatar
                        key={winner.playerId}
                        playerId={winner.playerId}
                        name={winner.name}
                        size={winners.length > 1 ? 48 : 64}
                        crowned
                        zoomable
                      />
                    ))}
                  </span>
                  <div>
                    <p className="poker-champion-name">
                      {open > 0
                        ? winners.length > 1
                          ? 'Van ganando la noche '
                          : 'Va ganando la noche '
                        : winners.length > 1
                          ? 'Ganaron la noche '
                          : 'Ganó la noche '}
                      {winners.map((winner, index) => (
                        <span key={winner.playerId}>
                          {index > 0 && (index === winners.length - 1 ? ' y ' : ', ')}
                          <RosterName playerId={winner.playerId} name={winner.name}>
                            <strong>{winner.name}</strong>
                          </RosterName>
                        </span>
                      ))}
                    </p>
                    <p className="poker-note">
                      {pointsLabel(best.leaguePoints)} · {best.wins}{' '}
                      {best.wins === 1 ? 'victoria' : 'victorias'}
                    </p>
                  </div>
                </div>
              )}

              {night.scores.length > 0 && (
                <ol className="board-night-points" aria-label="Puntos de la noche">
                  {night.scores.map((score) => (
                    <li key={score.playerId}>
                      <RosterAvatar
                        playerId={score.playerId}
                        name={score.name}
                        size={28}
                        zoomable
                        named
                      />
                      <RosterName playerId={score.playerId} name={score.name} />
                      <strong>{signed(score.leaguePoints)}</strong>
                    </li>
                  ))}
                </ol>
              )}

              <ul className="board-results board-history-matches">
                {night.matches.map((match) => {
                  const first =
                    match.status !== 'FINISHED' || match.sheet === 'COOP'
                      ? []
                      : match.sides
                          .filter((side) => side.placement === 1)
                          .flatMap((side) => side.playerIds);
                  return (
                    <li key={match.id}>
                      <Link to={`/partida?m=${match.id}`} className="board-result-row">
                        <GameArt name={match.gameName} />
                        <span>
                          <strong>{match.gameName}</strong>
                          <small>{winnerText(match, names)}</small>
                        </span>
                        <span className="poker-champion-faces">
                          {first.slice(0, 3).map((id) => (
                            <RosterAvatar
                              key={id}
                              playerId={id}
                              name={names.get(id) ?? '?'}
                              size={36}
                            />
                          ))}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}

        {history.isFetchNextPageError ? (
          <LoadError
            message="No se pudieron cargar las quedadas anteriores."
            retrying={history.isFetchingNextPage}
            onRetry={() => history.fetchNextPage()}
          />
        ) : (
          history.hasNextPage && (
            <button
              type="button"
              className="glass-btn board-center"
              disabled={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
            >
              {history.isFetchingNextPage ? 'Cargando…' : 'Ver quedadas anteriores'}
            </button>
          )
        )}
      </section>
    </BoardPeople>
  );
}
