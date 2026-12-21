import { useSearchParams } from 'react-router-dom';
import { useActiveLeague } from '../context/leagueData';
import Tabs from '../components/Tabs';
import { CompetitionTable } from './LeagueStandings';
import KnockoutDrawResults from './KnockoutDrawResults';

/**
 * «Resultados» de una liga de temporada completa: la tabla de la fase regular con sus zonas y, si la liga
 * juega las eliminatorias, sus cruces reales.
 */
export default function SeasonResults() {
  const { activeGroupSeasonPhases } = useActiveLeague();
  const [params, setParams] = useSearchParams();
  const knockouts = activeGroupSeasonPhases.includes('KNOCKOUTS');
  const view =
    knockouts && params.get('ver') === 'eliminatorias' ? 'eliminatorias' : 'clasificacion';

  return (
    <>
      {knockouts && (
        <Tabs
          className="season-phases"
          aria-label="Resultados de la temporada"
          fill
          idPrefix="season-results"
          panelId={(id) => `season-results-panel-${id}`}
          items={[
            { id: 'clasificacion', label: 'Clasificación' },
            { id: 'eliminatorias', label: 'Eliminatorias' },
          ]}
          value={view}
          onChange={(id) =>
            setParams(
              (current) => {
                const next = new URLSearchParams(current);
                next.set('ver', id);
                return next;
              },
              { replace: true },
            )
          }
        />
      )}
      <div
        id={`season-results-panel-${view}`}
        role={knockouts ? 'tabpanel' : undefined}
        aria-labelledby={knockouts ? `season-results-${view}` : undefined}
      >
        {view === 'eliminatorias' ? <KnockoutDrawResults /> : <CompetitionTable />}
      </div>
    </>
  );
}
