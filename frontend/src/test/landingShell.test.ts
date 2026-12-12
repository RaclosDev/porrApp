import indexHtml from '../../index.html?raw';
import { describe, expect, it } from 'vitest';
import { renderLandingShell } from '../seo/landingShell';
import { LANDING_COPY } from '../seo/pages';

describe('portada prerenderizada', () => {
  const html = renderLandingShell();
  const container = document.createElement('div');
  container.innerHTML = html;

  it('pinta la cabecera y la primera pantalla con los componentes de la app', () => {
    expect(container.querySelector('header.fam-header')).not.toBeNull();
    expect(container.querySelector('.app-container .fam-hero h1')?.textContent).toContain(
      LANDING_COPY.h1Marked,
    );
    expect(container.querySelector('.fam-lede')?.textContent).toBe(LANDING_COPY.lede);
    expect(container.querySelector('#btn-hero-login')).not.toBeNull();
  });

  it('deja el muro vacío (lo pinta el navegador) y sin imágenes ni precargas, que irían a todas las páginas', () => {
    expect(container.querySelector('.match-wall')).not.toBeNull();
    expect(container.querySelectorAll('.match-wall .match-card')).toHaveLength(0);
    expect(container.querySelector('.match-wall')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('link[rel="preload"]')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('index.html ya no precarga la captura de la demo, que ahora va más abajo', () => {
    expect(indexHtml).not.toContain('laliga-inicio-300.webp');
    expect(indexHtml).not.toContain('demo-inicio-300.webp');
  });
});
