import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import PaperLoading from '../components/PaperLoading';
import TrackerUnavailable from '../components/tracker/TrackerUnavailable';
import { nameMap, sideName } from '../components/board/boardFormat';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { fetchTournament, nextTournamentRound } from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';

const FORMATS = { SWISS: 'Suizo', LEAGUE: 'Liguilla', KNOCKOUT: 'Eliminatoria' } as const;

/** Torneo de una quedada: emparejamientos de cada ronda, clasificación 3-1-0 y pasar de ronda. */
export default function BoardTournament({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const nightId = params.get('n') ?? '';
  const names = useMemo(() => nameMap(board.league?.players ?? []), [board.league?.players]);
  const tournament = useQuery({
    queryKey: queryKeys.boardTournament(board.id, nightId),
    queryFn: () => fetchTournament(board.id, nightId),
    enabled: nightId !== '',
    retry: false,
  });

  if (board.query.isPending || tournament.isPending)
    return <PaperLoading label="Cargando el torneo" />;
  if (!board.league || !tournament.data) return <TrackerUnavailable error={tournament.error} />;
  const data = tournament.data;
  const rounds = [...new Set(data.matches.map((match) => match.tournamentRound ?? 0))].sort(
    (a, b) => b - a,
  );

  const next = async () => {
    const result = await board.run(
      () => nextTournamentRound(board.league!.id, data.nightId),
      'No se pudo emparejar la ronda',
    );
    if (result) {
      queryClient.setQueryData(queryKeys.boardTournament(board.id, nightId), result);
      void board.refresh();
    }
  };

  return (
    <section className="view-section active create-league tracker board">
      <header className="create-league-header tracker-head">
        <div>
          <h1 className="m-0 poster-title text-[1.8rem] text-[var(--text-main)]">
            Torneo de {data.gameName}
          </h1>
          <p className="create-league-progress">
            {FORMATS[data.format]} · {data.finished ? 'terminado' : `ronda ${data.round}`}
          </p>
        </div>
        <Link to="/" className="glass-btn create-league-small-btn">
          Mesa
        </Link>
      </header>

      <section
        className="paper-panel album-sheet tracker-section"
        aria-labelledby="board-tournament-table"
      >
        <h2 id="board-tournament-table" className="tracker-heading">
          Clasificación
        </h2>
        <div className="tracker-table-wrap">
          <table className="tracker-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Jugador</th>
                <th scope="col" className="is-num">
                  Pts
                </th>
                <th scope="col" className="is-num">
                  V-E-D
                </th>
                <th scope="col" className="is-num" title="Porcentaje de victorias de los rivales">
                  % riv.
                </th>
                <th scope="col" className="is-num">
                  Dif.
                </th>
              </tr>
            </thead>
            <tbody>
              {data.table.map((row, index) => (
                <tr
                  key={row.playerId}
                  className={row.eliminated ? 'is-out' : index === 0 ? 'is-leader' : undefined}
                >
                  <td>{index + 1}</td>
                  <th scope="row">{row.name}</th>
                  <td className="is-num">{row.points}</td>
                  <td className="is-num">
                    {row.wins}-{row.draws}-{row.losses}
                  </td>
                  <td className="is-num">{row.opponentsRate}</td>
                  <td className="is-num">{row.scoreDiff}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data.finished && !data.roundOpen && (
          <button
            type="button"
            className="glass-btn primary-btn"
            disabled={board.busy}
            onClick={() => void next()}
          >
            Emparejar la ronda {data.round + 1}
          </button>
        )}
        {data.roundOpen && (
          <p className="tracker-note">
            Cuando terminen todas las partidas de la ronda, se empareja la siguiente.
          </p>
        )}
        {data.finished && data.table[0] && (
          <p className="marker-ink board-result-headline">Gana {data.table[0].name}</p>
        )}
      </section>

      {rounds.map((round) => (
        <section key={round} className="paper-panel album-sheet tracker-section">
          <h2 className="tracker-heading">Ronda {round}</h2>
          <ul className="board-match-list">
            {data.matches
              .filter((match) => match.tournamentRound === round)
              .map((match) => (
                <li key={match.id}>
                  <Link to={`/partida?m=${match.id}`}>
                    {match.sides.map((side) => sideName(side, names)).join(' contra ')}
                    {' · '}
                    {match.status === 'PLAYING'
                      ? 'en juego'
                      : match.sides.map((side) => side.total).join('-')}
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
