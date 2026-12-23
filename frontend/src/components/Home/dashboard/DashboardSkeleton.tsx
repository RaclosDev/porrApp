import { useOnline } from '../../../services/connection';
import PaperLoading from '../../PaperLoading';
import { Skeleton } from '../../SkeletonBlock';

/** Filas de un panel mientras llegan sus datos. */
function SkeletonRows({ count, height }: { count: number; height: number }) {
  return (
    <div className="flex flex-col gap-1.5" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} height={height} radius={4} />
      ))}
    </div>
  );
}

/**
 * Los paneles de la portada con la forma que tendrán. Se enseñan hasta que llegan los partidos, el
 * ranking, la tabla y el aviso de predicciones pendientes, y entonces aparecen todos a la vez: si
 * no, cada panel pasaría de vacío a lleno por su cuenta y la página se iría estirando a saltos.
 */
export default function DashboardSkeleton() {
  const online = useOnline();
  if (!online) return <PaperLoading label="Cargando la liga" />;
  return (
    <div
      className="home-dashboard-grid"
      role="status"
      aria-label="Cargando la liga"
      aria-busy="true"
    >
      <div className="flat-panel flex flex-col gap-2 min-w-0 p-4">
        <Skeleton width="40%" height={20} />
        <SkeletonRows count={5} height={74} />
      </div>
      <div className="home-dashboard-sidebar">
        <div className="flat-panel p-4 flex flex-col gap-2.5">
          <Skeleton width="30%" height={20} />
          <SkeletonRows count={5} height={32} />
        </div>
        <div className="flat-panel p-4 flex flex-col gap-2.5">
          <Skeleton width="30%" height={20} />
          <SkeletonRows count={5} height={32} />
        </div>
      </div>
    </div>
  );
}
