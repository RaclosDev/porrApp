import { useEffect, useState } from 'react';

/**
 * Vuelve a pintar el componente cuando la persona regresa a la app (foco o pestaña visible). El
 * permiso de notificaciones no avisa cuando cambia: así se ve al volver de los ajustes del móvil.
 */
export function useRecheckOnReturn(): void {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === 'visible') setVersion((version) => version + 1);
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
}
