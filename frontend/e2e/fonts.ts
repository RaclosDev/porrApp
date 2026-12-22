import { expect, type Page } from '@playwright/test';

/** Las fuentes de producción (Anton e Inter) no se cortan: con una de reserva cambian anchos y títulos. */
export const isFontRequest = (url: URL): boolean =>
  ['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname);

/**
 * Espera a que las dos familias se hayan descargado. `document.fonts.ready` no basta: también se cumple
 * si la hoja de Google no llegó; `load` devuelve entonces una lista vacía.
 */
export async function realFonts(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const faces = await Promise.all(
            ['400 20px Anton', '400 16px Inter', '700 16px Inter'].map((font) =>
              document.fonts.load(font, 'Áñ1'),
            ),
          );
          return faces.every((loaded) => loaded.length > 0);
        }),
      { message: 'Anton e Inter cargadas', timeout: 10_000 },
    )
    .toBe(true);
}
