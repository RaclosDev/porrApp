import { useOnline } from '../../services/connection';
import PaperLoading from '../PaperLoading';
import { Skeleton } from '../SkeletonBlock';

/**
 * Esqueleto de la lista de partidos (O5): tarjetas con la forma de las reales (fecha y estado,
 * dos equipos y los tres signos), para que al llegar los datos nada se mueva de sitio.
 */
export default function MatchdaySkeleton({
  label = 'Cargando partidos y predicciones',
  cards = 4,
}: {
  label?: string;
  cards?: number;
}) {
  const online = useOnline();
  if (!online) return <PaperLoading label={label} />;
  return (
    <div className="md-skeleton" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: cards }, (_, card) => (
        <div className="md-match md-skeleton-card" key={card} aria-hidden="true">
          <div className="md-skeleton-top">
            <Skeleton width="38%" height={12} />
            <Skeleton width={64} height={20} radius={999} />
          </div>
          {[0, 1].map((row) => (
            <div className="md-skeleton-team" key={row}>
              <Skeleton width={24} height={24} radius={999} />
              <Skeleton width={row === 0 ? '46%' : '36%'} height={14} />
            </div>
          ))}
          <div className="md-skeleton-signs">
            {[0, 1, 2].map((sign) => (
              <Skeleton key={sign} height={40} radius={10} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
