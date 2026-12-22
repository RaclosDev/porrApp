import { useEffect, useState } from 'react';
import { getTheme, setTheme, THEME_EVENT, type Theme } from '../../utils/theme';

/** Cambia entre el tema oscuro y el claro. El icono enseña el tema al que se va. */
export default function ThemeToggle() {
  const [theme, setCurrent] = useState<Theme>(getTheme);
  useEffect(() => {
    // El tema también puede cambiarlo otro (el interruptor de la portada en la demo incrustada).
    const sync = (event: Event) => setCurrent((event as CustomEvent<Theme>).detail);
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'light' ? 'Modo claro' : 'Modo oscuro';

  return (
    <button
      type="button"
      onClick={() => {
        setTheme(next);
        setCurrent(next);
      }}
      className="glass-btn py-[9px] px-3 rounded-[8px] cursor-pointer text-[0.875rem] font-bold w-full flex items-center justify-center gap-2"
    >
      <span key={theme} className="icon-swap inline-flex">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {next === 'light' ? (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </>
          ) : (
            <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
          )}
        </svg>
      </span>
      {label}
    </button>
  );
}
