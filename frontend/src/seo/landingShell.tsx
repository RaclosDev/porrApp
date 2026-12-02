import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import PublicHeader from '../components/landing/PublicHeader';
import LandingHero, { LANDING_PAGE_CLASS } from '../components/landing/LandingHero';

const replaceOnce = (html: string, from: RegExp, to: string, what: string) => {
  const matches = html.match(new RegExp(from.source, 'g'))?.length ?? 0;
  if (matches !== 1) throw new Error(`landingShell: ${what} aparece ${matches} veces`);
  return html.replace(from, to);
};

/**
 * Primera pantalla de la portada tal como la pinta la app (cabecera y hero), en HTML. La usa la
 * build (vite/seoPrerender.ts) para servirla ya pintada en `/`; se ejecuta en Node, sin ventana.
 * El `<main>` repite las clases que le da Layout en la portada.
 *
 * Este HTML va en todas las páginas de la app, oculto salvo en la portada: la captura de la demo va
 * con loading="lazy" para que oculta no se descargue (en la portada la precarga index.html), y sin
 * la precarga que React añade a las imágenes con fetchpriority="high".
 */
export function renderLandingShell(): string {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <PublicHeader />
      <main className="app-container app-container--public">
        <div className={LANDING_PAGE_CLASS}>
          <LandingHero />
        </div>
      </main>
    </MemoryRouter>,
  );
  const withoutPreload = replaceOnce(
    html,
    /<link rel="preload" as="image"[^>]*\/>/,
    '',
    'la precarga de la captura',
  );
  return replaceOnce(withoutPreload, /<img /, '<img loading="lazy" ', 'la imagen');
}
