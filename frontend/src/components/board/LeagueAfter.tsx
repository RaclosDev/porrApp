import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { BoardMatch } from '../../services/endpoints/board';
import { boardSeasonStandingsQuery } from '../../services/leagueScreenQueries';
import { PlaceBadge } from '../PlaceBadge';
import { RosterAvatar } from '../RosterFaces';
import { pointsLabel, signed, standingRanks } from './boardFormat';

/** Tras una partida, cómo va la liga: los cinco primeros y, si no están, quienes la han jugado. */
export default function LeagueAfter({ leagueId, match }: { leagueId: string; match: BoardMatch }) {
  const { data } = useQuery(boardSeasonStandingsQuery(leagueId));
  // Una partida de otro año no mueve esta clasificación.
  if (!data?.rows?.length || !match.playedOn?.startsWith(data.season)) return null;
  const ranks = standingRanks(data.rows, data.mode);
  const played = new Set(match.sides.flatMap((side) => side.playerIds));
  /** Lo que ha sumado con esta partida. */
  const gained = (id: number) =>
    match.sides.find((side) => side.playerIds.includes(id))?.leaguePoints ?? 0;
  const rows = data.rows
    .map((row, index) => ({ row, rank: ranks[index], index }))
    .filter(({ row, index }) => index < 5 || played.has(row.playerId));

  return (
    <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-league-after">
      <header className="home-list-header">
        <h2 id="board-league-after">Así va la liga</h2>
        <Link className="home-link-btn" to="/ranking">
          Ver ranking
        </Link>
      </header>
      <ol className="board-rest">
        {rows.map(({ row, rank }) => (
          <li key={row.playerId}>
            <PlaceBadge place={rank} />
            <RosterAvatar playerId={row.playerId} name={row.name} size={32} />
            <span className="board-rest-name">{row.name}</span>
            {gained(row.playerId) !== 0 && (
              <span className="board-gain">{signed(gained(row.playerId))}</span>
            )}
            <strong>{pointsLabel(row.leaguePoints)}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}
