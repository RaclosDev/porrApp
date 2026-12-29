import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useActiveLeague, useSession } from '../context/leagueData';
import { useCustomLock } from '../hooks/useCustomLock';
import { useMyLeaguePrediction } from '../hooks/useLeaguePredictions';
import { myPredictionsQuery, seasonStandingsQuery } from '../services/queries';
import { carryRound } from '../utils/keptRound';
import { cleanZonePicks, tableComplete } from '../utils/seasonStandings';
import type { SeasonPhase } from '../types/api';
import Tabs from '../components/Tabs';
import SeasonStandingsPicker from '../components/season/SeasonStandingsPicker';
import KnockoutDrawPredictor from './KnockoutDrawPredictor';
import { LeagueMatchdays } from './MatchdayPredictor';
import PaperLoading from '../components/PaperLoading';

/** Fases en el orden en que se juegan, con su nombre y su valor en la dirección (`?fase=`). */
const PHASES: readonly { phase: SeasonPhase; id: string; label: string }[] = [
  { phase: 'STANDINGS', id: 'clasificacion', label: 'Clasificación' },
  { phase: 'MATCHDAYS', id: 'jornadas', label: 'Jornadas' },
  { phase: 'KNOCKOUTS', id: 'eliminatorias', label: 'Eliminatorias' },
];

const PANELS: Record<SeasonPhase, () => ReactNode> = {
  STANDINGS: () => <SeasonStandingsPicker />,
  MATCHDAYS: () => <LeagueMatchdays />,
  KNOCKOUTS: () => <KnockoutDrawPredictor />,
};

/**
 * «Mi porra» de una liga de temporada completa: una pestaña por fase que juega la liga. Se abre en la
 * que hay algo por elegir: las zonas mientras estén abiertas y sin acabar, las eliminatorias si hay una
 * ronda sorteada por jugar y, si no, las jornadas.
 */
export default function SeasonPredictor() {
  const { activeGroupId } = useSession();
  return <SeasonPhases key={activeGroupId} />;
}

function SeasonPhases() {
  const { activeGroupId, isAuthenticated } = useSession();
  const { activeGroupSeasonPhases } = useActiveLeague();
  const lock = useCustomLock(activeGroupId);
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const phases = useMemo(
    () => PHASES.filter((item) => activeGroupSeasonPhases.includes(item.phase)),
    [activeGroupSeasonPhases],
  );
  const plays = (phase: SeasonPhase) => activeGroupSeasonPhases.includes(phase);
  const zonesOpen = plays('STANDINGS') && lock.state != null && !lock.state.standingsLocked;
  const season = useQuery({
    ...seasonStandingsQuery(activeGroupId),
    enabled: Boolean(activeGroupId) && zonesOpen,
  });
  const mine = useQuery(myPredictionsQuery(isAuthenticated));
  const saved = useMyLeaguePrediction();

  const suggest = () => {
    const tables = season.data?.tables ?? [];
    const picks = cleanZonePicks(saved?.data?.standings ?? {}, tables);
    if (zonesOpen && !(tables.length && tables.every((table) => tableComplete(picks, table))))
      return 'clasificacion';
    const openRound = lock.state?.knockoutRounds?.some(
      (round) => round.drawn && round.ties.some((tie) => !tie.winner),
    );
    if (plays('KNOCKOUTS') && openRound) return 'eliminatorias';
    if (plays('MATCHDAYS')) return 'jornadas';
    return phases[0]?.id ?? null;
  };

  // La fase en la que se abre se decide una vez: acabar las zonas no cambia de pestaña solo.
  const [start, setStart] = useState<string | null>(null);
  const known = lock.state != null && (!zonesOpen || (!season.isLoading && !mine.isLoading));
  if (start === null && known && phases.length > 0) setStart(suggest());

  const requested = params.get('fase');
  const active = phases.some((item) => item.id === requested) ? requested : start;
  // Las fases ya abiertas siguen montadas: cambiar de pestaña no corta un guardado en curso.
  const [visited, setVisited] = useState<string[]>([]);
  if (active && !visited.includes(active)) setVisited([...visited, active]);

  if (!active) return <PaperLoading label="Cargando tu porra…" />;

  return (
    <>
      {phases.length > 1 && (
        <Tabs
          className="season-phases"
          aria-label="Fases de la temporada"
          fill
          idPrefix="season-phase"
          panelId={(id) => `season-panel-${id}`}
          items={phases.map((item) => ({ id: item.id, label: item.label }))}
          value={active}
          onChange={(id) =>
            setParams(
              (current) => {
                const next = new URLSearchParams(current);
                next.set('fase', id);
                return next;
              },
              { replace: true, state: carryRound(state, activeGroupId) },
            )
          }
        />
      )}
      {phases
        .filter((item) => visited.includes(item.id))
        .map((item) => (
          <div
            key={item.id}
            id={`season-panel-${item.id}`}
            role={phases.length > 1 ? 'tabpanel' : undefined}
            aria-labelledby={phases.length > 1 ? `season-phase-${item.id}` : undefined}
            hidden={item.id !== active}
          >
            {PANELS[item.phase]()}
          </div>
        ))}
    </>
  );
}
