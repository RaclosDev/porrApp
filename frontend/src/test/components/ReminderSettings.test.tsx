import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import ReminderSettings from '../../components/ReminderSettings';
import { fetchPushConfig, setPushPreferences } from '../../services/api';
import { enablePush, needsIosInstall, notificationPermission, testPush } from '../../services/push';
import { isAndroidApp, openAndroidNotificationSettings } from '../../services/androidApp';

vi.mock('../../services/androidApp', () => ({
  isAndroidApp: vi.fn(() => false),
  openAndroidNotificationSettings: vi.fn(),
}));
vi.mock('../../services/nativePush', async () => {
  const android = await import('../../services/androidApp');
  return {
    NATIVE_PUSH_CHANGED: 'porrapp:avisos-nativos',
    nativePushActive: () => false,
    syncNativeDevice: vi.fn(),
    openAppNotificationSettings: () =>
      (
        android as { openAndroidNotificationSettings?: () => void }
      ).openAndroidNotificationSettings?.(),
  };
});

vi.mock('../../services/api', () => ({ fetchPushConfig: vi.fn(), setPushPreferences: vi.fn() }));
vi.mock('../../services/push', () => ({
  enablePush: vi.fn(),
  testPush: vi.fn(),
  needsIosInstall: vi.fn(() => false),
  notificationPermission: vi.fn(() => 'granted'),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(enablePush).mockResolvedValue(true);
  vi.mocked(testPush).mockResolvedValue(undefined);
  vi.mocked(needsIosInstall).mockReturnValue(false);
  vi.mocked(notificationPermission).mockReturnValue('granted');
  vi.mocked(fetchPushConfig).mockResolvedValue({
    publicKey: 'KEY',
    remindersEnabled: true,
    memberJoinedEnabled: true,
    matchdayFinishedEnabled: true,
    pokerEnabled: true,
    boardGamesEnabled: true,
  });
  vi.mocked(setPushPreferences).mockResolvedValue(undefined);
  vi.mocked(isAndroidApp).mockReturnValue(false);
});

it('in the Android app with notifications off, opens the phone settings', async () => {
  vi.mocked(isAndroidApp).mockReturnValue(true);
  vi.mocked(notificationPermission).mockReturnValue('denied');
  vi.mocked(fetchPushConfig).mockResolvedValue({
    publicKey: 'KEY',
    remindersEnabled: true,
    memberJoinedEnabled: false,
    matchdayFinishedEnabled: true,
    pokerEnabled: true,
    boardGamesEnabled: true,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );

  expect(
    await screen.findByText(
      /^Las notificaciones de PorrApp están desactivadas en este móvil\. .*va a tu correo\.$/,
    ),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Activarlas en los ajustes del móvil' }));
  expect(openAndroidNotificationSettings).toHaveBeenCalledTimes(1);

  // Marcar un aviso también lleva a los ajustes, sin pedir un permiso que ya no se puede pedir.
  fireEvent.click(screen.getByRole('checkbox', { name: /cuando alguien/i }));
  await waitFor(() => expect(openAndroidNotificationSettings).toHaveBeenCalledTimes(2));
  expect(enablePush).not.toHaveBeenCalled();
});

it('tests only this device and distinguishes acceptance from display', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Probar notificaciones' }));
  expect(testPush).toHaveBeenCalledWith('KEY');
  expect(await screen.findByRole('status')).toHaveTextContent('Prueba aceptada');
  expect(screen.getByRole('status')).toHaveTextContent('Comprueba si aparece');
  expect(setPushPreferences).not.toHaveBeenCalled();
});

it('shows a test failure without claiming success', async () => {
  vi.mocked(testPush).mockRejectedValueOnce(new Error('El proveedor no ha aceptado la prueba'));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Probar notificaciones' }));
  expect(await screen.findByRole('status')).toHaveTextContent('El proveedor no ha aceptado');
});

it.each(['default', 'granted'] as const)(
  'registers the device before saving an enabled preference with permission %s',
  async (permission) => {
    vi.mocked(notificationPermission).mockReturnValue(permission);
    vi.mocked(fetchPushConfig).mockResolvedValue({
      publicKey: 'KEY',
      remindersEnabled: true,
      memberJoinedEnabled: false,
      matchdayFinishedEnabled: true,
      pokerEnabled: true,
      boardGamesEnabled: true,
    });
    vi.mocked(enablePush).mockImplementationOnce(async () => {
      expect(setPushPreferences).not.toHaveBeenCalled();
      return true;
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReminderSettings />
      </QueryClientProvider>,
    );
    const checkbox = await screen.findByRole('checkbox', {
      name: 'Avisarme cuando alguien se una a mis ligas',
    });
    fireEvent.click(checkbox);
    expect(enablePush).toHaveBeenCalledWith('KEY');
    await waitFor(() => expect(checkbox).toBeChecked());
    expect(setPushPreferences).toHaveBeenCalledWith({ memberJoinedEnabled: true });
  },
);

it.each(['denied', 'registration failure'])(
  'does not mark an alert as enabled after %s',
  async (failure) => {
    vi.mocked(fetchPushConfig).mockResolvedValue({
      publicKey: 'KEY',
      remindersEnabled: true,
      memberJoinedEnabled: false,
      matchdayFinishedEnabled: true,
      pokerEnabled: true,
      boardGamesEnabled: true,
    });
    if (failure === 'denied') vi.mocked(enablePush).mockResolvedValueOnce(false);
    else
      vi.mocked(enablePush).mockRejectedValueOnce(new Error('No se pudo registrar el dispositivo'));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReminderSettings />
      </QueryClientProvider>,
    );
    const checkbox = await screen.findByRole('checkbox', {
      name: 'Avisarme cuando alguien se una a mis ligas',
    });
    fireEvent.click(checkbox);
    await waitFor(() => expect(checkbox).not.toBeDisabled());
    expect(checkbox).not.toBeChecked();
    expect(setPushPreferences).not.toHaveBeenCalled();
  },
);

it('repairs this device without changing the account preferences', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Activar avisos en este dispositivo' }),
  );
  expect(enablePush).toHaveBeenCalledWith('KEY', { wait: true });
  expect(await screen.findByRole('status')).toHaveTextContent('Dispositivo registrado');
  expect(setPushPreferences).not.toHaveBeenCalled();
});

it('shows a registration failure and allows another attempt', async () => {
  vi.mocked(enablePush).mockRejectedValueOnce(new Error('Sin conexión'));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );
  const button = await screen.findByRole('button', { name: 'Activar avisos en este dispositivo' });
  fireEvent.click(button);
  expect(await screen.findByRole('status')).toHaveTextContent('Sin conexión');
  fireEvent.click(button);
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('Dispositivo registrado'),
  );
});

it('explains the installation requirement instead of offering registration in an iPhone tab', async () => {
  vi.mocked(needsIosInstall).mockReturnValue(true);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/En iPhone y iPad llegan solo/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Activar avisos en este dispositivo' }),
  ).not.toBeInTheDocument();
});

it('turns off only the new member alert', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );
  const memberJoined = await screen.findByRole('checkbox', {
    name: 'Avisarme cuando alguien se una a mis ligas',
  });
  const reminders = screen.getByRole('checkbox', {
    name: 'Recordarme las predicciones pendientes',
  });

  fireEvent.click(memberJoined);

  await waitFor(() => expect(memberJoined).not.toBeChecked());
  expect(setPushPreferences).toHaveBeenCalledWith({ memberJoinedEnabled: false });
  expect(reminders).toBeChecked();
});

it('turns off only the matchday finished alert', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );
  const matchdayFinished = await screen.findByRole('checkbox', {
    name: 'Avisarme cuando termine una jornada, con el ranking',
  });

  fireEvent.click(matchdayFinished);

  await waitFor(() => expect(matchdayFinished).not.toBeChecked());
  expect(setPushPreferences).toHaveBeenCalledWith({ matchdayFinishedEnabled: false });
  expect(
    screen.getByRole('checkbox', { name: 'Recordarme las predicciones pendientes' }),
  ).toBeChecked();
});

it.each([
  ['Avisarme de los torneos y del reloj de mis ligas de póker', 'pokerEnabled'],
  ['Avisarme cuando empiece un día de juego en mis ligas de juegos de mesa', 'boardGamesEnabled'],
] as const)(
  'pinta la casilla «%s» y la apaga y la enciende sin tocar las demás',
  async (name, key) => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReminderSettings />
      </QueryClientProvider>,
    );
    const checkbox = await screen.findByRole('checkbox', { name });
    expect(checkbox).toBeChecked();

    fireEvent.click(checkbox);

    await waitFor(() => expect(checkbox).not.toBeChecked());
    expect(setPushPreferences).toHaveBeenCalledWith({ [key]: false });
    for (const other of screen.getAllByRole('checkbox')) {
      if (other !== checkbox) expect(other).toBeChecked();
    }

    fireEvent.click(checkbox);

    await waitFor(() => expect(checkbox).toBeChecked());
    expect(enablePush).toHaveBeenCalledWith('KEY');
    expect(setPushPreferences).toHaveBeenLastCalledWith({ [key]: true });
    expect(screen.getAllByRole('checkbox')).toHaveLength(5);
  },
);

it('sin claves de push en el servidor, la sección dice que no hay avisos', async () => {
  vi.mocked(fetchPushConfig).mockResolvedValue({
    publicKey: null,
    remindersEnabled: true,
    memberJoinedEnabled: true,
    matchdayFinishedEnabled: true,
    pokerEnabled: true,
    boardGamesEnabled: true,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReminderSettings />
    </QueryClientProvider>,
  );

  expect(screen.getByRole('region', { name: 'Avisos' })).toBeInTheDocument();
  expect(
    await screen.findByText('Los avisos no están disponibles ahora mismo.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
});

it('si la configuración no llega, se puede reintentar', async () => {
  vi.mocked(fetchPushConfig).mockReset().mockRejectedValue(new Error('caído'));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}
    >
      <ReminderSettings />
    </QueryClientProvider>,
  );
  const retry = await screen.findByRole('button', { name: 'Reintentar' });
  vi.mocked(fetchPushConfig).mockResolvedValue({
    publicKey: 'clave',
    remindersEnabled: true,
    memberJoinedEnabled: true,
    matchdayFinishedEnabled: true,
    pokerEnabled: true,
    boardGamesEnabled: true,
  });
  fireEvent.click(retry);
  expect((await screen.findAllByRole('checkbox')).length).toBeGreaterThan(0);
});
