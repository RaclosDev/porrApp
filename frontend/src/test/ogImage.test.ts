import indexHtml from '../../index.html?raw';
import template from '../../scripts/og/portada.html?raw';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANDING_COPY } from '../seo/pages';

/**
 * La imagen que enseñan Google y WhatsApp al compartir la portada es public/og-portada.jpg. Desde
 * diciembre de 2026 sale de las portadas del perfil (RaclosDev/RaclosDev,
 * scripts/render-showcase.mjs); scripts/og/portada.html queda como plantilla antigua. Estas
 * comprobaciones evitan que se quede atrás respecto a la web, como pasó con la del papel y la tinta,
 * que siguió con el lema y el dominio viejos meses después.
 */
describe('imagen para redes de la portada', () => {
  const images = [...indexHtml.matchAll(/https:\/\/porrapp\.app\/(og-[\w-]+\.jpg)/g)].map(
    (match) => match[1],
  );

  it('og:image, twitter:image y los datos estructurados apuntan a la imagen generada', () => {
    expect(images.length).toBeGreaterThanOrEqual(3);
    expect(new Set(images)).toEqual(new Set(['og-portada.jpg']));
    // Vitest se ejecuta desde frontend/.
    const file = resolve(process.cwd(), 'public/og-portada.jpg');
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeGreaterThan(20_000);
  });

  it('la plantilla lleva el mismo lema que la portada', () => {
    const heading = /<h1>([^<]+)<\/h1>/.exec(template)?.[1];
    expect(heading).toBe(`${LANDING_COPY.h1} ${LANDING_COPY.h1Marked}`);
  });

  it('ni la plantilla ni las metaetiquetas llevan el dominio antiguo', () => {
    expect(template).not.toMatch(/raclos\.es/);
    expect(indexHtml).not.toMatch(/porra\.raclos\.es/);
  });
});
