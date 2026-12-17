// Genera public/og-portada.jpg (og:image de la portada) a partir de portada.html.
// Uso, desde frontend/: npm run og:render
// OJO: la imagen publicada desde diciembre de 2026 no sale de aquí, sino de las portadas del perfil
// (RaclosDev/RaclosDev, scripts/render-showcase.mjs). Ejecutar esto la sustituye por la versión
// antigua de papel.
import { chromium } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const template = fileURLToPath(new URL('./portada.html', import.meta.url));
const output = fileURLToPath(new URL('../../public/og-portada.jpg', import.meta.url));

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(pathToFileURL(template).href, { waitUntil: 'networkidle' });
  // Sin las fuentes cargadas saldría Arial y la imagen dejaría de parecerse a la web.
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() =>
    ['Anton', 'Inter'].filter((family) => !document.fonts.check(`40px ${family}`)),
  );
  if (fonts.length > 0) throw new Error(`No se cargaron las fuentes: ${fonts.join(', ')}`);
  await page.screenshot({ path: output, type: 'jpeg', quality: 88 });
  console.log(`Imagen generada en ${output}`);
} finally {
  await browser.close();
}
