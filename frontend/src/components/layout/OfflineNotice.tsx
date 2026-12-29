import { useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';
import { useOnline } from '../../services/connection';
import { hasUnkeptDrafts, onMemoryChange } from '../../services/safeStorage';

/** Aviso global de que no hay red. El contenedor está siempre para que el lector de pantalla lo anuncie. */
export default function OfflineNotice() {
  const online = useOnline();
  const unkept = useSyncExternalStore(onMemoryChange, hasUnkeptDrafts);
  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-[var(--toast-offset)] left-1/2 z-[110] w-max max-w-[calc(100vw-24px)] -translate-x-1/2"
    >
      {!online && (
        <p className="offline-pill m-0 flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--ink)] px-3 py-1 text-[0.8125rem] font-bold text-[var(--paper)]">
          <WifiOff size={14} className="shrink-0" aria-hidden="true" />
          {unkept ? 'Sin conexión ni espacio: no cierres la app' : 'Sin conexión'}
        </p>
      )}
    </div>
  );
}
