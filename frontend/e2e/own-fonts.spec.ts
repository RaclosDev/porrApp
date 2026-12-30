import { expect, test } from '@playwright/test';
import { realFonts } from './fonts';
import { ORIGIN } from './origin';

test('las letras de la app salen de su propio servidor y se precargan una sola vez', async ({
  page,
}) => {
  const fonts: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 401, json: {} });
    if (url.pathname.endsWith('.woff2')) fonts.push(url.pathname);
    return route.continue();
  });
  await page.goto('/login');
  await realFonts(page);
  const latin = fonts.filter((path) => !path.includes('latin-ext'));
  expect(latin.sort()).toEqual([
    expect.stringContaining('anton-latin-400'),
    expect.stringContaining('inter-latin-wght'),
  ]);
});
