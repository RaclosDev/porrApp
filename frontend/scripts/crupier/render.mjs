// Saca de la propia escena 3D las imágenes fijas del crupier (public/poker/crupier-*.webp): son las
// que se ven donde el navegador no puede con el 3D. Hay que repetirlo si cambian el modelo o la escena.
// Uso, desde frontend/ y en un equipo con tarjeta gráfica: npm run crupier:render
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const out = fileURLToPath(new URL('../../public/poker/', import.meta.url));

/** El hueco del crupier en la tarjeta, en píxeles de la imagen, y el margen que la imagen le deja alrededor. */
const SLOT = 480;
const PAD = { x: 0.3, top: 0.12, bottom: 0.02 };
const width = Math.round(SLOT * (1 + PAD.x * 2));
const height = Math.round(SLOT * (1 + PAD.top + PAD.bottom));

const POSES = { normal: 'Idle', dormido: 'Sleep', cartel: 'Hold' };

const server = await createServer({ server: { port: 5431, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  // Una página vacía del mismo origen: la app no tiene que arrancar.
  await page.route('**/crupier-render', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  );
  await page.goto(`${origin}/crupier-render`);
  for (const [name, mode] of Object.entries(POSES)) {
    const data = await page.evaluate(
      async ({ mode, width, height, fit }) => {
        const { mountCrupier3D } = await import('/src/components/poker/crupier/crupier3dScene.ts');
        const host = document.createElement('div');
        host.style.cssText = `width:${width}px;height:${height}px`;
        document.body.replaceChildren(host);
        const scene = await mountCrupier3D(host, {
          url: '/poker/crupier.glb',
          scene: true,
          target: [0, 2.08, 0],
          dist: 12,
          flatTable: true,
          halo: false,
        });
        scene.fit(fit);
        scene.mode(mode);
        // Lo que tarda en pasar de una postura a otra, y un instante con los ojos abiertos.
        await new Promise((resolve) => setTimeout(resolve, 3800));
        // El tapete liso se deja transparente: lo pinta la tarjeta y así no se nota dónde acaba la imagen.
        const still = document.createElement('canvas');
        still.width = width;
        still.height = height;
        const pen = still.getContext('2d');
        pen.drawImage(host.querySelector('canvas'), 0, 0);
        const image = pen.getImageData(0, 0, width, height);
        const felt = [47, 138, 76];
        for (let i = 0; i < image.data.length; i += 4) {
          if (felt.every((value, c) => Math.abs(image.data[i + c] - value) <= 3))
            image.data[i + 3] = 0;
        }
        pen.putImageData(image, 0, 0);
        const url = still.toDataURL('image/webp', 0.86);
        scene.dispose();
        return url;
      },
      {
        mode,
        width,
        height,
        fit: {
          x: PAD.x / (1 + PAD.x * 2),
          y: PAD.top / (1 + PAD.top + PAD.bottom),
          w: 1 / (1 + PAD.x * 2),
          h: 1 / (1 + PAD.top + PAD.bottom),
        },
      },
    );
    const file = Buffer.from(data.split(',')[1], 'base64');
    await writeFile(`${out}crupier-${name}.webp`, file);
    console.log(`crupier-${name}.webp ${width}×${height}, ${(file.length / 1024).toFixed(1)} KB`);
  }
} finally {
  await browser.close();
  await server.close();
}
