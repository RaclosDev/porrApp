import indexHtml from '../../index.html?raw';
import template from '../../scripts/og/portada.html?raw';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * La imagen que enseñan Google y WhatsApp al compartir la portada es public/og-portada.jpg: la pinta
 * `npm run og:render` con scripts/og/portada.html y las capturas del README. Estas comprobaciones evitan
 * que se quede atrás respecto a la web, como pasó con el lema y el dominio viejos.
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

  it('las imágenes de la plantilla existen', () => {
    const sources = [...template.matchAll(/<img src="([^"]+)"/g)].map((match) => match[1]);
    expect(sources).toHaveLength(4);
    for (const source of sources)
      expect(existsSync(resolve(process.cwd(), 'scripts/og', source)), source).toBe(true);
  });

  it('ni la plantilla ni las metaetiquetas llevan el dominio antiguo', () => {
    expect(template).not.toMatch(/raclos\.es/);
    expect(indexHtml).not.toMatch(/porra\.raclos\.es/);
  });
});
