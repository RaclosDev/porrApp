// Capturas móviles del README a partir del modo demo de la propia aplicación (`/demo`).
// La demo responde en el navegador con cuatro ligas ficticias (LaLiga, Mundial, UFC y póker), así que
// no hacen falta backend, base de datos ni cuenta.
// Uso, desde la raíz (por defecto contra la demo pública; con otra URL base, contra un servidor local):
//      node docs/screenshots/capture.mjs [url-base]
// También rehace las capturas de la demo que enseña la portada en el móvil (frontend/public/landing).
// Hace falta tarjeta gráfica: el crupier se captura en 3D.
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium, expect } = require('@playwright/test');

const base = new URL(process.argv[2] ?? 'https://porrapp.app').origin;
const out = fileURLToPath(new URL('./', import.meta.url));
const posters = fileURLToPath(new URL('../../frontend/public/landing/', import.meta.url));
const FONTS = ['Inter', 'Anton'];

const openCard = (name) => (page) =>
  page
    .getByRole('button', { name: `Ver el cromo de ${name}`, exact: true })
    .first()
    .click();

/** Marca unas elecciones 1X2 en los primeros partidos para que la jornada no salga en blanco. */
const pick = (signs) => async (page) => {
  const buttons = page.locator('.md-sign-btn');
  for (const [i, sign] of signs.entries()) {
    await buttons.nth(i * 3 + ['1', 'X', '2'].indexOf(sign)).click();
    // La primera predicción abre la sugerencia de instalar la app.
    const gotIt = page.getByRole('button', { name: 'Entendido', exact: true });
    if (await gotIt.isVisible()) await gotIt.click();
  }
  // Los avisos de «guardado» desaparecen solos.
  await page.waitForTimeout(4000);
  await page.evaluate(() => window.scrollTo(0, 0));
};

/**
 * Qué se captura en cada liga: ruta, nombre del archivo y, si hace falta, un paso previo dentro
 * de la pantalla.
 */
const LEAGUES = {
  laliga: [
    ['/', 'league-home'],
    ['/jornadas', 'matchday', pick(['1', 'X', '1', '2'])],
    // El podio cuenta los puntos hacia arriba: se espera a que llegue al total.
    ['/ranking', 'league-ranking', (page) => page.waitForTimeout(3500)],
    ['/ranking', 'player-card', openCard('Aitana')],
  ],
  mundial: [
    ['/', 'home'],
    [
      '/bracket',
      'bracket',
      async (page) => {
        await page.getByRole('tab', { name: 'Cuadro', exact: true }).first().click();
        await page.getByRole('tab', { name: 'Cuartos', exact: true }).first().click();
      },
    ],
    [
      '/bracket',
      'groups',
      async (page) => {
        await page.getByRole('tab', { name: 'Grupos', exact: true }).first().click();
        // Los grupos quedan bajo los mejores terceros: se sube el primero hasta la cabecera fija.
        await page
          .getByRole('heading', { name: 'Grupo A', exact: true })
          .evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 100));
      },
    ],
  ],
  ufc: [['/jornadas', 'ufc']],
  poker: [
    ['/', 'poker-home'],
    ['/poker/mesa', 'poker-table'],
    ['/poker/historico', 'poker-history'],
    ['/poker/estadisticas', 'poker-stats'],
  ],
};

/** El inicio de cada liga en los dos temas, para el móvil de la portada. */
const POSTERS = { laliga: 'inicio', mundial: 'mundial', ufc: 'ufc', poker: 'poker' };
const POSTER_SIZE = { width: 402, height: 870 };

/** Lo que delataría la demo en la captura: el texto visible no puede nombrarla. */
const DEMO_WORDS = /\bdemo\b|ficticio|ejemplo/i;

const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});

/** La demo abierta en una liga, sin su aviso, y las esperas que necesita cada captura. */
async function openDemo(league, { viewport, theme }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    // Con menos movimiento el crupier se queda en su imagen fija, y aquí se quiere el 3D.
    reducedMotion: league === 'poker' ? 'no-preference' : 'reduce',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const settle = async () => {
    await page.waitForLoadState('load');
    await page.waitForFunction(
      () =>
        ![...document.querySelectorAll('[class*="skeleton"]')].some(
          (el) => el.getClientRects().length,
        ),
      null,
      { timeout: 15000 },
    );
    await page.evaluate(async (fonts) => {
      await Promise.all(fonts.map((font) => document.fonts.load(`16px "${font}"`)));
      await document.fonts.ready;
    }, FONTS);
    // Fotos, escudos y banderas visibles cargados del todo: ni huecos ni imágenes rotas.
    await page.waitForFunction(
      () =>
        [...document.images].every((img) => {
          const r = img.getBoundingClientRect();
          const visible = r.width > 0 && r.bottom > 0 && r.top < innerHeight;
          return !visible || (img.complete && img.naturalWidth > 0);
        }),
      null,
      { timeout: 20000 },
    );
    for (const font of FONTS) {
      expect(await page.evaluate((family) => document.fonts.check(`16px "${family}"`), font)).toBe(
        true,
      );
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    // El crupier, ya en 3D y no con la imagen fija que se ve mientras carga.
    if (await page.locator('.poker-empty-stage').count()) {
      await page.locator('.poker-empty-stage canvas').first().waitFor();
      await expect(page.locator('.crupier-still')).toHaveCount(0);
    }
    // Las cifras del póker cuentan hacia arriba al entrar.
    await page.waitForTimeout(league === 'poker' ? 2500 : 800);
  };

  /** Comprobaciones de la captura ya preparada: nada que delate la demo ni fotos de reserva. */
  const check = async (name) => {
    const problems = await page.evaluate((pattern) => {
      const found = [];
      const onScreen = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
      };
      if (new RegExp(pattern, 'i').test(document.body.innerText)) found.push('texto de demo');
      const initials = [...document.querySelectorAll('.user-avatar-ink')].filter(onScreen);
      if (initials.length) found.push(`${initials.length} avatares con iniciales`);
      const toasts = [...document.querySelectorAll('[data-sonner-toast]')].filter(onScreen);
      if (toasts.length) found.push('avisos flotantes');
      return found;
    }, DEMO_WORDS.source);
    if (problems.length) throw new Error(`${name}: ${problems.join(', ')}`);
  };

  // El aviso de la demo y su selector de ligas no forman parte de la app real.
  await page.addInitScript(() => {
    const style = document.createElement('style');
    style.textContent = '#demo-mode-banner { display: none !important; }';
    document.addEventListener('DOMContentLoaded', () => document.head.append(style));
  });
  await page.goto(`${base}/demo?liga=${league}`);
  await page.locator('#demo-mode-banner').waitFor({ state: 'attached' });
  const rejectCookies = page.getByRole('button', { name: 'Rechazar', exact: true });
  if (await rejectCookies.isVisible()) await rejectCookies.click();
  // La demo arranca siempre en oscuro: el tema claro se lo pone la portada que la contiene.
  await page.evaluate((detail) => {
    document.documentElement.dataset.theme = detail;
    window.dispatchEvent(new CustomEvent('porrapp:theme', { detail }));
  }, theme);
  return { context, page, errors, settle, check };
}

try {
  for (const [league, screens] of Object.entries(LEAGUES)) {
    // PNG de 804 × 1748.
    const { context, page, errors, settle, check } = await openDemo(league, {
      viewport: { width: 402, height: 874 },
      theme: 'dark',
    });

    for (const [route, name, prepare] of screens) {
      // Navegación interna: una recarga completa perdería el estado de la demo en memoria.
      if (new URL(page.url()).pathname !== route) {
        await page.locator(`nav a[href="${route}"]`).last().click();
        await page.waitForURL(`${base}${route}`);
      }
      await settle();
      await page.evaluate(() => window.scrollTo(0, 0));
      if (prepare) {
        await prepare(page);
        await settle();
      }
      await check(name);
      await page.screenshot({ path: `${out}/${name}.png`, animations: 'disabled' });
      console.log(`✓ ${name}.png`);
      // Un cromo abierto tapa la pantalla siguiente.
      await page.keyboard.press('Escape');
    }

    if (errors.length) throw new Error(`Errores en la demo de ${league}: ${errors.join(' ; ')}`);
    await context.close();
  }

  for (const [league, slug] of Object.entries(POSTERS)) {
    for (const theme of ['dark', 'light']) {
      const { context, page, settle, check } = await openDemo(league, {
        viewport: POSTER_SIZE,
        theme,
      });
      await settle();
      const name = `demo-${slug}${theme === 'light' ? '-claro' : ''}`;
      await check(name);
      const shot = (await page.screenshot({ animations: 'disabled' })).toString('base64');
      for (const width of [300, 600]) {
        const webp = await page.evaluate(
          async ({ shot, width }) => {
            const image = new Image();
            image.src = `data:image/png;base64,${shot}`;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = Math.round((width * 1298) / 600);
            const pen = canvas.getContext('2d');
            pen.imageSmoothingQuality = 'high';
            pen.drawImage(image, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL('image/webp', 0.82).split(',')[1];
          },
          { shot, width },
        );
        await writeFile(`${posters}${name}-${width}.webp`, Buffer.from(webp, 'base64'));
      }
      console.log(`✓ ${name}`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}
