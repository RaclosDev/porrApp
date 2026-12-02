import indexHtml from '../../index.html?raw';
import { describe, expect, it } from 'vitest';
import { renderLandingShell } from '../seo/landingShell';
import { LANDING_COPY } from '../seo/pages';

describe('portada prerenderizada', () => {
  const html = renderLandingShell();
  const container = document.createElement('div');
  container.innerHTML = html;
  const poster = container.querySelector<HTMLImageElement>('img.landing-live__poster');

  it('pinta la cabecera y la primera pantalla con los componentes de la app', () => {
    expect(container.querySelector('header.fam-header')).not.toBeNull();
    expect(container.querySelector('main .fam-hero h1')?.textContent).toContain(
      LANDING_COPY.h1Marked,
    );
    expect(container.querySelector('.fam-lede')?.textContent).toBe(LANDING_COPY.lede);
    expect(container.querySelector('#btn-hero-login')).not.toBeNull();
  });

  it('enseña la captura del móvil, que no se descarga donde va oculta', () => {
    expect(poster).not.toBeNull();
    expect(poster?.getAttribute('loading')).toBe('lazy');
    // Ni la precarga que React añade a las imágenes con fetchpriority="high": va en todas las páginas.
    expect(container.querySelector('link[rel="preload"]')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('index.html precarga la misma captura que pinta la portada', () => {
    const srcset = poster?.getAttribute('srcset') ?? '';
    expect(srcset).not.toBe('');
    expect(indexHtml).toContain(`'${srcset}'`);
    expect(indexHtml).toContain(`imageSizes = '${poster?.getAttribute('sizes')}'`);
  });
});
