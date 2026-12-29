import { expect, test, type Page } from '@playwright/test';
import { LEAGUES, mockPredictionApp } from './predictionMocks';

test.use({
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
  viewport: { width: 390, height: 844 },
});

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: /móvil/ }).getByRole('link', { name });
const participants = (page: Page) => page.getByRole('button', { name: /participante/ });
const openParticipants = (page: Page) => participants(page).click();
const dialogs = (page: Page) => page.locator('[aria-modal="true"]');

/** Del ranking al inicio, para que «Atrás» tenga adónde volver. */
async function openHome(page: Page) {
  await mockPredictionApp(page, LEAGUES.matchday);
  await page.route('**/api/groups/3/members', (route) =>
    route.fulfill({ json: [{ userId: 7, participantName: 'Auditor', paid: true }] }),
  );
  // El panel de administrar pide las reglas: sin ellas las deja en blanco.
  await page.route('**/api/groups/3/scoring', (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto('/ranking');
  await tab(page, 'Inicio').click();
  await expect(participants(page)).toBeVisible();
}

test('«Atrás» cierra el diálogo y el siguiente ya sale de la pantalla', async ({ page }) => {
  await openHome(page);
  await openParticipants(page);
  await expect(dialogs(page)).toHaveCount(1);

  await page.goBack();
  await expect(dialogs(page)).toHaveCount(0);
  await expect(page).toHaveURL(/:\d+\/$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/ranking$/);
});

test('cerrado desde la pantalla no deja una entrada de más', async ({ page }) => {
  await openHome(page);
  for (let round = 0; round < 3; round += 1) {
    await openParticipants(page);
    await dialogs(page).press('Escape');
    await expect(dialogs(page)).toHaveCount(0);
  }
  await page.waitForFunction(() => !window.history.state?.porrappDialog);
  await page.goBack();
  await expect(page).toHaveURL(/\/ranking$/);
});

test('con un cromo encima de una hoja, «Atrás» los cierra de uno en uno', async ({ page }) => {
  await openHome(page);
  await openParticipants(page);
  await expect(dialogs(page)).toHaveCount(1);
  await dialogs(page)
    .getByRole('button', { name: /Auditor/ })
    .first()
    .click();
  await expect(dialogs(page)).toHaveCount(2);

  await page.goBack();
  await expect(dialogs(page)).toHaveCount(1);
  await page.goBack();
  await expect(dialogs(page)).toHaveCount(0);
  await expect(page).toHaveURL(/:\d+\/$/);
});

test('Escape cierra los menús de la cabecera y el foco vuelve a su botón', async ({ page }) => {
  await openHome(page);
  for (const button of [
    page.getByRole('button', { name: 'Menú de usuario' }),
    page.locator('#btn-league-title'),
  ]) {
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(button).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
  }
});

test('ir a otra pantalla desde un diálogo y volver no pasa por entradas vacías', async ({
  page,
}) => {
  await openHome(page);
  await tab(page, 'Ranking').click();
  await page.getByRole('button', { name: 'Ver el cromo de Auditor', exact: true }).first().click();
  await dialogs(page).getByRole('button', { name: 'Ver las jornadas' }).click();
  await expect(page).toHaveURL(/\/jornadas$/);
  await expect(dialogs(page)).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/\/ranking$/);
  await page.waitForFunction(() => !window.history.state?.porrappDialog);
  await page.goBack();
  await expect(page).toHaveURL(/:\d+\/$/);
});

for (const close of ['«Atrás»', 'su botón']) {
  test(`administrar desde el inicio vuelve al inicio al cerrar con ${close}, sin dar rodeos`, async ({
    page,
  }) => {
    await openHome(page);
    await page.getByRole('button', { name: 'Administrar' }).click();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(page).toHaveURL(/\/mis-ligas$/);

    if (close === '«Atrás»') await page.goBack();
    else
      await dialogs(page).getByRole('button', { name: 'Cerrar administración de la liga' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(participants(page)).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/ranking$/);
  });
}

test('el aviso de instalar espera a que se cierre la ventana abierta', async ({ page }) => {
  await openHome(page);
  await openParticipants(page);
  await expect(dialogs(page)).toHaveCount(1);
  await page.evaluate(async () => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => Promise.resolve(),
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    window.dispatchEvent(event);
    await new Promise((done) => setTimeout(done, 300));
  });
  const install = page.getByRole('button', { name: 'Instalar', exact: true });
  await expect(install).toHaveCount(0);

  await dialogs(page).press('Escape');
  await expect(dialogs(page)).toHaveCount(0);
  await expect(install).toBeVisible();
});

test('recargar con un diálogo abierto no deja su entrada en el historial', async ({ page }) => {
  await openHome(page);
  await openParticipants(page);
  await expect(dialogs(page)).toHaveCount(1);
  await page.reload();
  await expect(participants(page)).toBeVisible();
  await page.waitForFunction(() => !window.history.state?.porrappDialog);
  await page.goBack();
  await expect(page).toHaveURL(/\/ranking$/);
});

test('con cambios sin guardar, «Atrás» pregunta; otra vez «Atrás» se queda y «Salir» sale', async ({
  page,
}) => {
  await mockPredictionApp(page, LEAGUES.custom);
  await page.goto('/ranking');
  await tab(page, 'Mi porra').click();
  await page.getByRole('button', { name: 'Pasar a Rojos' }).first().click();
  const question = page.getByRole('alertdialog', { name: '¿Salir sin guardar?' });

  await page.goBack();
  await expect(question).toBeVisible();
  await expect(page).toHaveURL(/\/prediction$/);
  await page.goBack();
  await expect(question).toHaveCount(0);
  await expect(page).toHaveURL(/\/prediction$/);

  await page.goBack();
  await question.getByRole('button', { name: 'Salir' }).click();
  await expect(page).toHaveURL(/\/ranking$/);
});

test('con la pregunta de unos ajustes a medias, «Atrás» la cierra y los ajustes siguen', async ({
  page,
}) => {
  await openHome(page);
  await page.getByRole('button', { name: 'Menú de usuario' }).click();
  await page.getByRole('button', { name: /^Ajustes/ }).click();
  const settings = page.getByRole('dialog', { name: 'Ajustes de cuenta' });
  await settings.getByRole('textbox').first().fill('Otro nombre');
  const question = page.getByRole('alertdialog', { name: '¿Salir sin guardar?' });

  for (let round = 0; round < 2; round += 1) {
    await page.goBack();
    await expect(question).toBeVisible();
    // La hoja vuelve a ocupar su entrada un momento después de preguntar.
    await page.waitForFunction(() => window.history.state?.porrappDepth === 2);
    await page.goBack();
    await expect(question).toHaveCount(0);
    await expect(settings).toBeVisible();
    await page.waitForFunction(() => window.history.state?.porrappDepth === 1);
  }
  await page.goBack();
  await question.getByRole('button', { name: 'Salir' }).click();
  await expect(settings).toHaveCount(0);
  await page.waitForFunction(() => !window.history.state?.porrappDialog);
  await page.goBack();
  await expect(page).toHaveURL(/\/ranking$/);
});
