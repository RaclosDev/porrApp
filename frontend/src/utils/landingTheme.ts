import { useEffect, useState } from 'react';
import type { Theme } from './theme';

/**
 * Tema de la portada, aparte del de la app. Por defecto, el del sistema (claro u oscuro del móvil o del
 * ordenador); si alguien lo cambia con el botón de la cabecera, se guarda en este navegador y manda eso.
 * index.html lo aplica antes de pintar (data-landing-theme en <html>).
 */
const KEY = 'porrapp-landing-theme';
const EVENT = 'porrapp:landing-theme';
const SYSTEM_DARK = '(prefers-color-scheme: dark)';

function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

function systemTheme(): Theme {
  return window.matchMedia?.(SYSTEM_DARK).matches ? 'dark' : 'light';
}

export function getLandingTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  return storedTheme() ?? systemTheme();
}

function applyLandingTheme(theme: Theme): void {
  if (theme === 'dark') document.documentElement.dataset.landingTheme = 'dark';
  else delete document.documentElement.dataset.landingTheme;
  window.dispatchEvent(new CustomEvent<Theme>(EVENT, { detail: theme }));
}

/** Lo elige quien visita: desde ese momento manda su elección y no el sistema. */
export function setLandingTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    /* Sin almacenamiento el tema vale solo para esta visita. */
  }
  applyLandingTheme(theme);
}

/** El tema de la portada, al día si lo cambia el botón o, sin elección guardada, el sistema. */
export function useLandingTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(getLandingTheme);
  useEffect(() => {
    const sync = (event: Event) => setTheme((event as CustomEvent<Theme>).detail);
    window.addEventListener(EVENT, sync);
    const system = window.matchMedia?.(SYSTEM_DARK);
    const followSystem = () => {
      if (storedTheme() === null) applyLandingTheme(systemTheme());
    };
    system?.addEventListener('change', followSystem);
    return () => {
      window.removeEventListener(EVENT, sync);
      system?.removeEventListener('change', followSystem);
    };
  }, []);
  return theme;
}
