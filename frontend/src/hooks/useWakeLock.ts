import { useEffect } from 'react';

/**
 * Mantiene la pantalla encendida mientras `active` sea cierto, donde el navegador lo permita.
 *
 * @param idleMs Si se da, la suelta tras ese rato sin tocar nada y el siguiente toque la vuelve a pedir.
 */
export function useWakeLock(active: boolean, idleMs?: number) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined;
    let sentinel: WakeLockSentinel | null = null;
    let asking = false;
    let wanted = true;
    let timer = 0;
    const request = async () => {
      if (asking || (sentinel && !sentinel.released)) return;
      asking = true;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (wanted) sentinel = lock;
        else void lock.release();
      } catch {
        // Sin permiso (ahorro de batería, pestaña oculta): todo sigue funcionando igual.
      } finally {
        asking = false;
      }
    };
    const release = () => {
      wanted = false;
      void sentinel?.release();
      sentinel = null;
    };
    const keep = () => {
      wanted = true;
      void request();
      if (idleMs === undefined) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(release, idleMs);
    };
    // El navegador la suelta al ocultar la pestaña: se pide otra vez al volver, o con el siguiente toque.
    const onVisible = () => {
      if (document.visibilityState === 'visible') keep();
    };
    keep();
    if (idleMs === undefined) document.addEventListener('visibilitychange', onVisible);
    else document.addEventListener('pointerdown', keep);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('pointerdown', keep);
      release();
    };
  }, [active, idleMs]);
}
