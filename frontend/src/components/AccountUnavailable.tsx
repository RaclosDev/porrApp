import { useAppStore } from '../store/useAppStore';
import LoadError from './LoadError';
import { PageSkeleton } from './Skeleton';

/**
 * Hay sesión, pero este dispositivo aún no sabe de quién: se espera al perfil y, si no ha llegado, se
 * reintenta. Pedir que inicie sesión aquí engañaría: ya la tiene.
 */
export default function AccountUnavailable() {
  const profileChecked = useAppStore((state) => state.profileChecked);
  if (!profileChecked) return <PageSkeleton />;
  return (
    <section className="view-section active">
      <div className="paper-panel album-sheet">
        <LoadError
          message="No se ha podido cargar tu cuenta."
          onRetry={() => window.location.reload()}
        />
      </div>
    </section>
  );
}
