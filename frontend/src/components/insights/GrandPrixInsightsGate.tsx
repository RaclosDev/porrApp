import type { ReactNode } from 'react';
import LoadError from '../LoadError';
import PaperLoading from '../PaperLoading';
import type { useGrandPrixInsights } from '../../hooks/useGrandPrixInsights';
import { InsightsNotice } from './InsightCard';

type Insights = ReturnType<typeof useGrandPrixInsights>;

/**
 * Muestra las estadísticas de Fórmula 1 solo cuando hay algún Gran Premio cerrado: hasta que
 * empieza la clasificación, las predicciones de los demás están ocultas.
 */
export default function GrandPrixInsightsGate({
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
  if (insights.races.length === 0) {
    return (
      <InsightsNotice title="Todavía no hay ningún Gran Premio cerrado" illustration="closing">
        Se ven cuando empieza cada clasificación.
      </InsightsNotice>
    );
  }
  return children;
}
