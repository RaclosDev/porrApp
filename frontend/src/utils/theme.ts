export type Theme = 'dark' | 'light';

const KEY = 'porrapp-theme';
/** Aviso en la ventana cuando cambia el tema, para que el botón del tema se entere aunque no lo cambie él. */
export const THEME_EVENT = 'porrapp:theme';
/** Mensaje con el que la portada fija el tema de la demo que lleva dentro del móvil. */
export const THEME_MESSAGE = 'porrapp-theme';
const BAR = { dark: '#0c0d10', light: '#f4f3f0' } as const;

/** Tema guardado; por defecto el oscuro, que es el de la marca. */
export function getTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[theme]);
}

export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* Sin almacenamiento el tema vale solo para esta visita. */
  }
  applyTheme(theme);
  window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: theme }));
}

applyTheme(getTheme());

// Dentro del móvil de la portada (iframe del mismo origen), la portada elige el tema con su interruptor.
if (window.parent !== window) {
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin || event.source !== window.parent) return;
    const data = event.data as { type?: unknown; theme?: unknown } | null;
    if (data?.type === THEME_MESSAGE && (data.theme === 'dark' || data.theme === 'light')) {
      setTheme(data.theme);
    }
  });
}
