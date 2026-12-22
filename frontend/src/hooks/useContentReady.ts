import { useEffect, useState } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { useSplashGone } from './useSplashGone';

/** Entre que llega el código de la pantalla y pide sus datos hay un hueco: no cuenta como cargada. */
const QUIET_MS = 800;

/**
 * La primera pantalla ya tiene su contenido: sin la pantalla de arranque y sin nada cargando por
 * primera vez durante un momento. Una vez cierto, no vuelve atrás.
 */
export function useContentReady(): boolean {
  const splashGone = useSplashGone();
  const loading = useIsFetching({ predicate: (query) => query.state.status === 'pending' }) > 0;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready || loading || !splashGone) return undefined;
    const timer = setTimeout(() => setReady(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, [ready, loading, splashGone]);
  return ready;
}
