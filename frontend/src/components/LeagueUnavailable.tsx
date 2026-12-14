import { useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '../utils/errors';

interface Props {
  error?: unknown;
  title?: string;
  /** Vuelve a pedir lo que falló; sin él solo queda ir a las ligas. */
  onRetry?: () => unknown;
  /** Para quien ya sabe si el reintento sigue en curso; si no, se mira la promesa de `onRetry`. */
  retrying?: boolean;
}

/**
 * La liga no se ha podido cargar (borrada, sin acceso o sin conexión). La misma pantalla en porras,
 * póker, juegos y torneos: qué ha pasado, reintentar y volver a las ligas.
 */
export default function LeagueUnavailable({
  error,
  title = 'No hemos podido abrir la liga',
  onRetry,
  retrying,
}: Props) {
  const [waiting, setWaiting] = useState(false);
  const busy = retrying ?? waiting;
  const retry = async () => {
    setWaiting(true);
    try {
      await onRetry?.();
    } finally {
      setWaiting(false);
    }
  };
  return (
    <section className="view-section active create-league">
      <div className="paper-panel album-sheet create-league-sheet league-unavailable" role="alert">
        <h1 className="poster-title create-league-title">{title}</h1>
        <p className="create-league-hint">
          {errorMessage(error, 'Vuelve a intentarlo o elige otra de tus ligas.')}
        </p>
        <div className="create-league-done-actions">
          {onRetry && (
            <button
              type="button"
              className="glass-btn primary-btn create-league-wide-btn"
              disabled={busy}
              onClick={() => void retry()}
            >
              {busy ? 'Reintentando…' : 'Reintentar'}
            </button>
          )}
          <Link to="/mis-ligas" className="glass-btn create-league-wide-btn">
            Ver mis ligas
          </Link>
        </div>
      </div>
    </section>
  );
}
