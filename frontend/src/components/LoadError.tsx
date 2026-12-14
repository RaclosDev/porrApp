import { useState } from 'react';

interface Props {
  message: string;
  /** Vuelve a pedir lo que falló; sin él solo queda el aviso. */
  onRetry?: () => unknown;
  /** Para quien ya sabe si el reintento sigue en curso; si no, se mira la promesa de `onRetry`. */
  retrying?: boolean;
  className?: string;
}

/**
 * Una sección de la pantalla no se ha podido cargar: qué ha fallado y, si se puede, reintentar.
 * Para la liga entera está `LeagueUnavailable`.
 */
export default function LoadError({ message, onRetry, retrying, className }: Props) {
  const [waiting, setWaiting] = useState(false);
  const busy = retrying ?? waiting;
  const retry = async () => {
    setWaiting(true);
    try {
      await onRetry?.();
    } catch {
      // Si vuelve a fallar, el aviso sigue en pantalla: basta con soltar el botón.
    } finally {
      setWaiting(false);
    }
  };
  return (
    <div className={className ? `load-error ${className}` : 'load-error'} role="alert">
      <p>{message}</p>
      {onRetry && (
        <button
          type="button"
          className="glass-btn load-error-retry"
          disabled={busy}
          onClick={() => void retry()}
        >
          {busy ? 'Reintentando…' : 'Reintentar'}
        </button>
      )}
    </div>
  );
}
