import { useOnline } from '../../services/connection';
import PaperLoading from '../PaperLoading';
import { Skeleton } from '../SkeletonBlock';

/**
 * Esqueleto de la clasificación (O5): el podio de tres cromos y las filas de la tabla con su
 * puesto, su cara, su nombre y sus puntos, para que al llegar los datos nada se mueva de sitio.
 */
export default function LeaderboardSkeleton({ label = 'Cargando clasificación', rows = 8 }) {
  const online = useOnline();
  if (!online) return <PaperLoading label={label} />;
  return (
    <section
      className="lb-skeleton paper-panel album-sheet"
      role="status"
      aria-busy="true"
      aria-label={label}
    >
      <span className="sr-only">{label}</span>
      <div className="lb-skeleton-podium" aria-hidden="true">
        {[2, 1, 3].map((place) => (
          <div className={`lb-skeleton-place is-place-${place}`} key={place}>
            <Skeleton width={place === 1 ? 52 : 40} height={place === 1 ? 52 : 40} radius={999} />
            <Skeleton width="70%" height={12} />
            <Skeleton width="40%" height={18} />
          </div>
        ))}
      </div>
      <div className="lb-skeleton-table" aria-hidden="true">
        {Array.from({ length: rows }, (_, row) => (
          <div className="lb-skeleton-row" key={row}>
            <Skeleton width={24} height={16} />
            <Skeleton width={28} height={28} radius={999} />
            <Skeleton width={row % 2 === 0 ? '44%' : '32%'} height={13} />
            <Skeleton width={44} height={16} />
          </div>
        ))}
      </div>
    </section>
  );
}
