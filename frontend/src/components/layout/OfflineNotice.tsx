import { WifiOff } from 'lucide-react';
import { useOnline } from '../../services/connection';

/** Aviso global de que no hay red. El contenedor está siempre para que el lector de pantalla lo anuncie. */
export default function OfflineNotice() {
  const online = useOnline();
  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-[var(--toast-offset)] left-1/2 z-[110] -translate-x-1/2"
    >
      {!online && (
        <p className="offline-pill m-0 flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--ink)] px-3 py-1 text-[0.8125rem] font-bold text-[var(--paper)]">
          <WifiOff size={14} aria-hidden="true" />
          Sin conexión
        </p>
      )}
    </div>
  );
}
