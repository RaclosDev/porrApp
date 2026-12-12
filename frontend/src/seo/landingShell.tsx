import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import PublicHeader from '../components/landing/PublicHeader';
import LandingHero from '../components/landing/LandingHero';
import { LANDING_PAGE_CLASS } from '../components/landing/pageClass';

/**
 * Primera pantalla de la portada tal como la pinta la app (cabecera y hero), en HTML. La usa la
 * build (vite/seoPrerender.ts) para servirla ya pintada en `/`; se ejecuta en Node, sin ventana.
 * El contenedor repite las clases del `<main>` que le da Layout en la portada, pero es un <div>: el
 * <main> de la página es el del contenido prerenderizado de #root, y solo debe haber uno.
 *
 * Este HTML va en todas las páginas de la app, oculto salvo en la portada. El héroe no lleva <img>:
 * las banderas del muro van como fondo, que en un elemento oculto no se descarga. Si se colara una
 * imagen, la build falla aquí en vez de descargarla en todas las páginas.
 */
export function renderLandingShell(): string {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <PublicHeader />
      <div className="app-container app-container--public">
        <div className={LANDING_PAGE_CLASS}>
          <LandingHero />
        </div>
      </div>
    </MemoryRouter>,
  );
  if (/<img |<link rel="preload"/.test(html)) {
    throw new Error('landingShell: la primera pantalla no debe llevar imágenes ni precargas');
  }
  return html;
}
