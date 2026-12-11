import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import PublicHeader from '../components/landing/PublicHeader';
import LandingHero from '../components/landing/LandingHero';
import { LANDING_PAGE_CLASS } from '../components/landing/pageClass';

/**
 * Primera pantalla de la portada tal como la pinta la app (cabecera y hero), en HTML. La usa la
 * build (vite/seoPrerender.ts) para servirla ya pintada en `/`; se ejecuta en Node, sin ventana.
 * El `<main>` repite las clases que le da Layout en la portada.
 *
 * Este HTML va en todas las páginas de la app, oculto salvo en la portada. El héroe no lleva <img>:
 * las banderas del muro van como fondo, que en un elemento oculto no se descarga. Si se colara una
 * imagen, la build falla aquí en vez de descargarla en todas las páginas.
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
  if (/<img |<link rel="preload"/.test(html)) {
    throw new Error('landingShell: la primera pantalla no debe llevar imágenes ni precargas');
  }
  return html;
}
