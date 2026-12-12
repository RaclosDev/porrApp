import InkStamp from '../InkStamp';
import AnimatedNumber from '../AnimatedNumber';
import { TriangleAlert } from 'lucide-react';
import type { SaveStatus } from '../../hooks/useMatchdayPredictor';

interface MatchdayHeaderProps {
  title: string;
  isLocked: boolean;
  /** Mientras cargan los partidos no se sabe cuántos hay: no se pinta un «0/0» falso. */
  isLoading: boolean;
  predicted: number;
  total: number;
  /** Superviviente: se elige un equipo por jornada, no se predicen todos los partidos. */
  survivor?: boolean;
  /** Se está mirando lo que predijo otra persona: mi cuenta no viene a cuento. */
  watching?: string;
  saveStatus: SaveStatus;
  errorMsg: string;
  onRetry: () => void;
}

/**
 * Cabecera de la jornada: progreso y estado del guardado. Cada signo se guarda al elegirlo,
 * así que no hay botón de guardar; si falla, se ofrece reintentar.
 */
export default function MatchdayHeader({
  title,
  isLocked,
  isLoading,
  predicted,
  total,
  survivor = false,
  watching,
  saveStatus,
  errorMsg,
  onRetry,
}: MatchdayHeaderProps) {
  return (
    <>
      <div className="md-page-header">
        <div className="min-w-0">
          <h1>{title}</h1>
          <p className="md-page-sub">
            {isLocked ? (
              <InkStamp>Porra cerrada</InkStamp>
            ) : isLoading ? (
              <span className="skeleton inline-block h-[0.9em] w-24 rounded" aria-hidden="true" />
            ) : watching ? (
              `Predicciones de ${watching}`
            ) : (
              <>
                {survivor ? (
                  predicted > 0 ? (
                    'Equipo elegido'
                  ) : (
                    'Sin equipo elegido'
                  )
                ) : total > 0 && predicted >= total ? (
                  `✓ Todo completado (${predicted}/${total})`
                ) : (
                  <AnimatedNumber
                    value={total - predicted}
                    format={(n) => `Por completar: ${Math.round(n)} de ${total}`}
                  />
                )}
                {/* El signo pulsado ya enseña que se ha apuntado: esto queda para lectores de pantalla. */}
                <span className="sr-only" role="status" aria-live="polite">
                  {saveStatus === 'saving' && 'Guardando…'}
                  {saveStatus === 'saved' && 'Guardado'}
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      {saveStatus === 'error' && errorMsg && (
        <div className="md-save-notice is-error" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          <span className="min-w-0 flex-1">{errorMsg}</span>
          <button type="button" className="md-save-retry" onClick={onRetry}>
            Reintentar
          </button>
        </div>
      )}
    </>
  );
}
