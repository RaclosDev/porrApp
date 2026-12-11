import { useEffect, useState } from 'react';
import type { Theme } from './theme';

/**
 * Tema de la portada, aparte del de la app: la portada nace en papel claro y la app en su pared oscura.
 * Se guarda en este navegador y index.html lo aplica antes de pintar (data-landing-theme en <html>).
 */
const KEY = 'porrapp-landing-theme';
const EVENT = 'porrapp:landing-theme';

export function getLandingTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  try {
    return window.localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function setLandingTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    /* Sin almacenamiento el tema vale solo para esta visita. */
  }
  if (theme === 'dark') document.documentElement.dataset.landingTheme = 'dark';
  else delete document.documentElement.dataset.landingTheme;
  window.dispatchEvent(new CustomEvent<Theme>(EVENT, { detail: theme }));
}

/** El tema de la portada, al día aunque lo cambie otro componente. */
export function useLandingTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(getLandingTheme);
  useEffect(() => {
    const sync = (event: Event) => setTheme((event as CustomEvent<Theme>).detail);
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return theme;
}
