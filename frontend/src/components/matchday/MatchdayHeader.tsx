import InkStamp from '../InkStamp';
import AnimatedNumber from '../AnimatedNumber';
import { TriangleAlert } from 'lucide-react';
import { useSlow } from '../../hooks/useSlow';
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
  /** Superviviente: ya ha caído. Lo dice su barra; aquí no se le pide equipo. */
  eliminated?: boolean;
  /** Se está mirando lo que predijo otra persona: mi cuenta no viene a cuento. */
  watching?: string;
  /** Los partidos no se han podido cargar: no se cuenta nada. */
  unavailable?: boolean;
  /** Predicciones de la liga, de cualquier jornada, que el servidor aún no ha confirmado. */
  unsent: number;
  /** Aún se está tocando: lo elegido sale junto al parar. */
  paused?: boolean;
  /** Aviso de lo que se perdió por llegar con el partido cerrado. */
  discardedNotice: string | null;
  onDismissDiscarded: () => void;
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
  eliminated = false,
  watching,
  unavailable = false,
  unsent,
  paused = false,
  discardedNotice,
  onDismissDiscarded,
  saveStatus,
  errorMsg,
  onRetry,
}: MatchdayHeaderProps) {
  const slow = useSlow(unsent > 0 && !paused);
  const allPicked = !survivor && total > 0 && predicted >= total;
  const saveError = saveStatus === 'error' && errorMsg;
  const notSent = unsent > 0 && (slow || saveStatus === 'error');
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
            ) : unavailable ? null : watching ? (
              `Predicciones de ${watching}`
            ) : (
              <>
                {survivor ? (
                  predicted > 0 ? (
                    'Equipo elegido'
                  ) : eliminated ? null : (
                    'Sin equipo elegido'
                  )
                ) : allPicked ? (
                  unsent > 0 ? (
                    !notSent && 'Guardando…'
                  ) : discardedNotice ? (
                    `Guardadas: ${predicted}`
                  ) : (
                    `✓ Todo completado (${predicted}/${total})`
                  )
                ) : total === 0 ? null : (
                  <AnimatedNumber
                    value={total - predicted}
                    format={(n) => `Por completar: ${Math.round(n)} de ${total}`}
                  />
                )}
                {notSent && `${allPicked ? '' : ' · '}Sin enviar: ${unsent}`}
                {/* El signo pulsado ya enseña que se ha apuntado: esto queda para lectores de pantalla. */}
                <span className="sr-only" role="status" aria-live="polite">
                  {notSent ? 'Sin enviar' : saveStatus === 'saving' && 'Guardando…'}
                  {saveStatus === 'saved' && 'Guardado'}
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      {/* Fijos sobre la barra: el fallo puede llegar con la cabecera ya fuera de la vista. */}
      {discardedNotice && !saveError && (
        <div className="md-save-notice is-error is-fixed" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          <span className="min-w-0 flex-1">{discardedNotice}</span>
          <button type="button" className="md-save-retry" onClick={onDismissDiscarded}>
            Vale
          </button>
        </div>
      )}
      {saveError && (
        <div className="md-save-notice is-error is-fixed" role="alert">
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
