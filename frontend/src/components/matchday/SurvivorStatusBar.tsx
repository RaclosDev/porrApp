import type { SurvivorStatus } from '../../types/api';
import AnimatedNumber from '../AnimatedNumber';
import { Skeleton } from '../SkeletonBlock';

interface SurvivorStatusBarProps {
  status: SurvivorStatus | null;
  /** Aún no se sabe si sigue vivo. */
  loading?: boolean;
  /** NFL: se juega por semanas («Semana 9»), no por jornadas. */
  weeks?: boolean;
  /** Persona a la que se está mirando; sin ella es la situación propia. */
  name?: string;
}

/**
 * Superviviente: si el usuario sigue vivo, cuántas jornadas lleva superadas, cuántas vidas le quedan
 * (si la liga da más de una) y qué equipos ya ha usado (no se pueden repetir).
 */
export default function SurvivorStatusBar({
  status,
  loading = false,
  weeks = false,
  name,
}: SurvivorStatusBarProps) {
  if (loading)
    return (
      <div className="md-survivor-status" aria-hidden="true">
        <Skeleton width="55%" height={18} />
        <Skeleton width="80%" height={18} />
      </div>
    );
  // Sin respuesta no se dice «Sigues vivo»: puede que no lo esté.
  if (!status)
    return name ? (
      <div className="md-survivor-status">
        <span className="text-muted">{name}: sin datos</span>
      </div>
    ) : null;
  const unit = weeks ? 'semana' : 'jornada';
  const survived = status.survived;
  const used = status.picks.map((pick) => !pick.cancelled && pick.teamName).filter(Boolean);
  const round = status.eliminatedRound;
  const lives = status.lives ?? 1;
  const livesLeft = status.livesLeft ?? lives;
  const howTo = `Un ganador por ${unit}, sin repetir`;
  return (
    <div
      className={`md-survivor-status${status.eliminated ? ' is-out' : ''}`}
      role="status"
      aria-live="polite"
    >
      {status.eliminated ? (
        <strong>
          Eliminado{round ? ` en ${weeks ? 'la ' : ''}${round}` : ''}
          {status.missed ? ' por no elegir equipo' : ''}
        </strong>
      ) : (
        <strong>{name ? 'Sigue vivo' : 'Sigues vivo'}</strong>
      )}
      <span>
        <AnimatedNumber
          value={survived}
          format={(n) =>
            `${Math.round(n)} ${survived === 1 ? `${unit} superada` : `${unit}s superadas`}`
          }
        />
      </span>
      {lives > 1 && !status.eliminated && (
        <span>
          <AnimatedNumber value={livesLeft} format={(n) => `${Math.round(n)} de ${lives} vidas`} />
        </span>
      )}
      {(used.length > 0 || !name) && (
        <span className="text-muted">{used.length > 0 ? `Usados: ${used.join(', ')}` : howTo}</span>
      )}
    </div>
  );
}
