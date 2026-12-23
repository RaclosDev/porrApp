// Pinta portada.html en la imagen para redes (public/og-portada.jpg) y en la cabecera del README.
// Uso, desde frontend/, después de rehacer las capturas (docs/screenshots/capture.mjs): npm run og:render
// Al cambiar la imagen para redes hay que subir el ?v= de sus URL en index.html.
import { chromium } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const template = pathToFileURL(path('./portada.html')).href;
const OUTPUTS = [
  { file: path('../../public/og-portada.jpg'), height: 840, scale: 0.75 }, // 1200 × 630
  { file: path('../../../docs/screenshots/hero.jpg'), height: 800, scale: 1.6 }, // 2560 × 1280
];

const browser = await chromium.launch();
try {
  for (const { file, height, scale } of OUTPUTS) {
    const page = await browser.newPage({
      viewport: { width: 1600, height },
      deviceScaleFactor: scale,
    });
    await page.goto(template, { waitUntil: 'networkidle' });
    // Sin las fuentes cargadas saldría Arial y la imagen dejaría de parecerse a la web.
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return ['Anton', 'Inter'].filter((family) => !document.fonts.check(`40px ${family}`));
    });
    if (fonts.length > 0) throw new Error(`No se cargaron las fuentes: ${fonts.join(', ')}`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 90 });
    console.log(`Imagen generada en ${file}`);
    await page.close();
  }
} finally {
  await browser.close();
}
