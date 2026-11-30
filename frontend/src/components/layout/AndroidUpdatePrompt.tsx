import { useState } from 'react';
import { androidAppOutdated, openAndroidStoreListing } from '../../services/androidApp';

const DISMISSED_KEY = 'porrapp:android-update-dismissed';
const DAY_MS = 24 * 60 * 60 * 1000;

function dismissedRecently(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISSED_KEY));
    return Number.isFinite(at) && Date.now() - at < DAY_MS;
  } catch {
    return false;
  }
}

/**
 * Aviso de la app de Google Play cuando hay una versión más nueva publicada. Casi todo PorrApp es la
 * web y se actualiza sola: esto es solo para la parte nativa (acceso con Google, ajustes de
 * notificaciones, pantalla de arranque). Si se cierra, vuelve como mucho una vez al día.
 */
export default function AndroidUpdatePrompt() {
  const [hidden, setHidden] = useState(() => !androidAppOutdated() || dismissedRecently());
  if (hidden) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    } catch {
      // Sin almacenamiento, se cierra solo esta vez.
    }
    setHidden(true);
  };

  return (
    <div
      role="region"
      aria-label="Nueva versión de PorrApp"
      className="paper-panel album-sheet fixed bottom-[calc(90px_+_env(safe-area-inset-bottom,_0px))] md:bottom-5 left-1/2 z-[999998] flex w-[90%] max-w-[350px] -translate-x-1/2 flex-col items-center gap-2.5 rounded-[4px] border border-[var(--ink)] px-5 py-[15px] shadow-[4px_4px_0_rgba(0,0,0,0.2)]"
    >
      <p className="m-0 text-center font-bold text-main">Hay una versión nueva de PorrApp</p>
      <p className="m-0 text-center text-sm text-main">
        Actualízala en Google Play para tener las últimas mejoras.
      </p>
      <div className="mt-[5px] flex gap-2.5">
        <button
          type="button"
          onClick={() => {
            dismiss();
            openAndroidStoreListing();
          }}
          className="glass-btn primary-btn px-[15px] py-2 font-bold text-main"
        >
          Actualizar
        </button>
        <button type="button" onClick={dismiss} className="glass-btn px-[15px] py-2">
          Ahora no
        </button>
      </div>
    </div>
  );
}
