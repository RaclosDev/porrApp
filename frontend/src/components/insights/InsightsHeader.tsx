import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BarChart3, Search } from 'lucide-react';
import { useActiveLeague } from '../../context/leagueData';
import { LEAGUE_INSIGHTS } from '../../context/leagueInsights';
import { prefetchRoute } from '../layout/prefetchRoute';
import Tabs from '../Tabs';

interface InsightsHeaderProps {
  leagueName: string;
  /** Resumen bajo el título, p. ej. "21 cuadros · Mundial terminado". */
  summary?: string;
}

/**
 * Título de Estadísticas y Buscador, con el cambio entre las dos páginas en las clases de liga
 * que tienen buscador.
 */
export default function InsightsHeader({ leagueName, summary }: InsightsHeaderProps) {
  const { leagueKind } = useActiveLeague();
  const { stats, tab, search } = LEAGUE_INSIGHTS[leagueKind];
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const current = pathname === '/search' ? '/search' : '/stats';
  // Sin enlaces que precargar al pasar el ratón: se descarga la otra página al entrar.
  const hasTabs = Boolean(stats && search);
  useEffect(() => {
    if (hasTabs) prefetchRoute(current === '/search' ? '/stats' : '/search');
  }, [hasTabs, current]);
  return (
    <header className="mb-5 flex flex-col items-center gap-3 text-center">
      <div>
        <h1 className="sr-only">Estadísticas de la liga</h1>
        <p className="mt-1 text-[0.9375rem] text-muted">
          <span className="font-semibold text-main">{leagueName}</span>
          {summary ? ` · ${summary}` : ''}
        </p>
      </div>
      {stats && search && (
        <Tabs
          aria-label="Estadísticas"
          fill
          className="max-w-105"
          items={[
            { id: '/stats', label: tab ?? stats, icon: <BarChart3 size={16} aria-hidden="true" /> },
            { id: '/search', label: 'Buscador', icon: <Search size={16} aria-hidden="true" /> },
          ]}
          value={current}
          onChange={(to) => void navigate(to)}
        />
      )}
    </header>
  );
}
