import type { ReactNode } from 'react';
import LoadError from '../LoadError';
import PaperLoading from '../PaperLoading';
import type { useKnockoutInsights } from '../../hooks/useKnockoutInsights';
import { InsightsNotice } from './InsightCard';

type Insights = Pick<
  ReturnType<typeof useKnockoutInsights>,
  'hasLeague' | 'loading' | 'error' | 'entries' | 'nextLockAt' | 'sentCount' | 'nobodySent'
> & { groupsClosed?: string[]; retry: () => unknown };

const formatLock = (value: string | null) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('es-ES', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * Muestra las estadísticas de un cuadro solo cuando ya hay elecciones cerradas: mientras un cruce
 * se puede cambiar, lo que ha puesto cada uno sigue oculto.
 */
export default function KnockoutInsightsGate({
  insights,
  children,
}: {
  insights: Insights;
  children: ReactNode;
}) {
  if (!insights.hasLeague) {
    return (
      <InsightsNotice title="No hay ninguna liga seleccionada">
        Elige una liga en el menú de arriba para ver sus estadísticas.
      </InsightsNotice>
    );
  }
  if (insights.loading) {
    return <PaperLoading label="Cargando estadísticas" embedded />;
  }
  if (insights.error) {
    return (
      <LoadError
        message="No se pudieron cargar las predicciones de la liga."
        onRetry={insights.retry}
      />
    );
  }
  if (insights.entries.length === 0) {
    if (insights.nobodySent) {
      return (
        <InsightsNotice title="Nadie envió su predicción" illustration="closing">
          Ya está cerrada.
        </InsightsNotice>
      );
    }
    const closed = insights.groupsClosed;
    if (closed?.length) {
      return (
        <InsightsNotice
          title={
            closed.length === 1 ? `Grupo ${closed[0]} cerrado` : `${closed.length} grupos cerrados`
          }
          illustration="closing"
        >
          {insights.sentCount > 0
            ? 'Lo que puso cada uno se ve en el Ranking. '
            : 'Nadie ha enviado su predicción todavía. '}
          Aquí salen los cruces cuando se cierran.
        </InsightsNotice>
      );
    }
    const lock = formatLock(insights.nextLockAt);
    const sent = insights.sentCount;
    return (
      <InsightsNotice title="Todavía no hay predicciones cerradas" illustration="closing">
        {lock ? `El próximo cierre es el ${lock}.` : 'Se ven cuando se cierra cada cruce.'}
        {sent > 0 && ` ${sent} ${sent === 1 ? 'enviada' : 'enviadas'}.`}
      </InsightsNotice>
    );
  }
  return children;
}
