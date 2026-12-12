import { useEffect, useState } from 'react';
import type { Theme } from './theme';

/**
 * Tema de las páginas públicas, aparte del de la app: el del sistema (claro u oscuro del móvil o del
 * ordenador), sin botón para cambiarlo. index.html lo aplica antes de pintar (data-landing-theme en
 * <html>) y aquí se sigue si el sistema cambia con la página abierta.
 */
const SYSTEM_DARK = '(prefers-color-scheme: dark)';

function systemTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia?.(SYSTEM_DARK).matches ? 'dark' : 'light';
}

function applyLandingTheme(theme: Theme): void {
  if (theme === 'dark') document.documentElement.dataset.landingTheme = 'dark';
  else delete document.documentElement.dataset.landingTheme;
}

/** El tema de las páginas públicas, al día si el sistema cambia de claro a oscuro. */
export function useLandingTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(systemTheme);
  useEffect(() => {
    const system = window.matchMedia?.(SYSTEM_DARK);
    const follow = () => {
      const next = systemTheme();
      applyLandingTheme(next);
      setTheme(next);
    };
    system?.addEventListener('change', follow);
    return () => system?.removeEventListener('change', follow);
  }, []);
  return theme;
}
