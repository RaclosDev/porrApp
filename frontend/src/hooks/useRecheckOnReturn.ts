import { useEffect, useState } from 'react';
import { NATIVE_PUSH_CHANGED } from '../services/nativePush';

/**
 * Vuelve a pintar el componente cuando la persona regresa a la app (foco o pestaña visible). El
 * permiso de notificaciones no avisa cuando cambia: así se ve al volver de los ajustes del móvil.
 * En la app de Android, también cuando llega la respuesta de la app sobre sus avisos.
 */
export function useRecheckOnReturn(): void {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === 'visible') setVersion((version) => version + 1);
    };
    const changed = () => setVersion((version) => version + 1);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener(NATIVE_PUSH_CHANGED, changed);
    return () => {
      window.removeEventListener(NATIVE_PUSH_CHANGED, changed);
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
}
