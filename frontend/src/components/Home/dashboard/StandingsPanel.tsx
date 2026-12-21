import type { LeagueHomeData } from '../../../hooks/useLeagueHomeData';
import Flag from '../../Flag';
import MiniRow from './MiniRow';
import PanelHeader from './PanelHeader';

/** Tabla corta de equipos de la competición. */
export default function StandingsPanel({
  standings,
  limit,
  onSeeAll,
}: {
  standings: NonNullable<LeagueHomeData['standings']>;
  limit: number;
  onSeeAll: () => void;
}) {
  return (
    <div className="home-summary-panel flat-panel p-4">
      <PanelHeader title={standings.title} onSeeAll={onSeeAll} />
      <ol className="flex flex-col gap-1.5 m-0 p-0 list-none" aria-label={standings.title}>
        {standings.rows.slice(0, limit).map((row) => (
          <MiniRow
            key={row.team}
            {...row}
            crest={
              <Flag team={row.team} logo={row.logo} style={{ width: '20px', height: '20px' }} />
            }
          />
        ))}
      </ol>
    </div>
  );
}
