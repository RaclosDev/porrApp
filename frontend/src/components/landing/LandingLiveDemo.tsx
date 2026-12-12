import { useEffect, useRef, useState } from 'react';
import { THEME_MESSAGE, type Theme } from '../../utils/theme';
import { useLandingTheme } from '../../utils/landingTheme';

/** Ligas de la demo con captura propia; la de LaLiga es la que abre /demo sin elegir. */
const POSTER_SLUG: Record<string, string> = {
  laliga: 'inicio',
  mundial: 'mundial',
  ufc: 'ufc',
  poker: 'poker',
};

/** Captura de la demo en cada tema, para el móvil en pantallas pequeñas. */
function posterOf(league: string | undefined, theme: Theme): string {
  const slug = POSTER_SLUG[league ?? 'laliga'] ?? 'inicio';
  return `/landing/demo-${slug}${theme === 'light' ? '-claro' : ''}`;
}
const DESKTOP = '(min-width: 1024px)';

// Ancho real en puntos de la pantalla de un iPhone 17 (402 × 874): la app se pinta a ese tamaño y se escala.
const IPHONE_W = 402;

// La /demo de verdad, dentro de un móvil, al lado del texto del hero. En el ordenador la app carga desde el
// principio, sin una captura delante que luego haya que cambiar por ella. En móviles y tabletas el móvil enseña una
// captura de la misma pantalla que abre la demo: allí a pantalla completa ya es de móvil.
interface LandingLiveDemoProps {
  /** Liga de la demo con la que abre (`/demo?liga=…`); sin ella, la de siempre. */
  league?: string;
}

export default function LandingLiveDemo({ league }: LandingLiveDemoProps) {
  const start = league ? `/demo?liga=${league}` : '/demo';
  // En la build (vite/seoPrerender.ts) no hay ventana: se pinta la del móvil, la única que se prerenderiza.
  const [desktop, setDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(DESKTOP).matches,
  );

  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const sync = () => setDesktop(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // La app ve un iPhone 17 de verdad (402 px de ancho) y aquí se reduce al tamaño del móvil dibujado.
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = screen.current;
    if (!el || !desktop) return;
    const fit = () => el.style.setProperty('--live-scale', String(el.clientWidth / IPHONE_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [desktop]);

  // La demo va en el tema de la portada: se le manda al iframe cada vez que cambia.
  const theme = useLandingTheme();
  const frame = useRef<HTMLIFrameElement>(null);
  const sendTheme = () =>
    frame.current?.contentWindow?.postMessage(
      { type: THEME_MESSAGE, theme },
      window.location.origin,
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(sendTheme, [theme, desktop]);
  const poster = posterOf(league, theme);

  return (
    <figure className="landing-live-wrap">
      <div className="app-phone landing-live">
        <div ref={screen} className="landing-live__screen">
          {desktop ? (
            <iframe
              ref={frame}
              src={start}
              title="Demo de PorrApp"
              loading="lazy"
              className="landing-live__frame"
              onLoad={sendTheme}
            />
          ) : (
            <>
              <img
                src={`${poster}-300.webp`}
                srcSet={`${poster}-300.webp 300w, ${poster}-600.webp 600w`}
                sizes="390px"
                alt="Inicio de la demo de PorrApp, con los partidos y la clasificación de una liga de ejemplo"
                width="600"
                height="1298"
                loading="lazy"
                className="landing-live__poster"
              />
              {/* En el móvil la captura también abre la demo; «Probar la demo», al lado, es la entrada accesible. */}
              <a href={start} className="absolute inset-0" tabIndex={-1} aria-hidden="true">
                <span className="sr-only">Abrir la demo</span>
              </a>
            </>
          )}
        </div>
      </div>
    </figure>
  );
}
