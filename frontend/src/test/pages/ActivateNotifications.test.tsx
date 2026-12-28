import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ActivateNotifications from '../../pages/ActivateNotifications';
import { isAndroidApp } from '../../services/androidApp';
import { fetchPushConfig, setPushPreferences } from '../../services/api';
import { openAppNotificationSettings } from '../../services/nativePush';
import { enablePush, notificationPermission, syncThisDevice } from '../../services/push';

vi.mock('../../services/api', () => ({ fetchPushConfig: vi.fn(), setPushPreferences: vi.fn() }));
vi.mock('../../services/androidApp', async (original) => ({
  ...(await original<typeof import('../../services/androidApp')>()),
  isAndroidApp: vi.fn(),
}));
vi.mock('../../services/nativePush', async (original) => ({
  ...(await original<typeof import('../../services/nativePush')>()),
  openAppNotificationSettings: vi.fn(),
}));
vi.mock('../../services/push', () => ({
  enablePush: vi.fn(),
  needsIosInstall: () => false,
  notificationPermission: vi.fn(),
  syncThisDevice: vi.fn(),
}));
vi.mock('../../components/landing/MatchWall', () => ({ default: () => null }));

const config = {
  publicKey: 'clave',
  remindersEnabled: false,
  memberJoinedEnabled: true,
  matchdayFinishedEnabled: false,
  pokerEnabled: true,
  boardGamesEnabled: true,
  nativeEnabled: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchPushConfig).mockResolvedValue(config);
  vi.mocked(setPushPreferences).mockResolvedValue(undefined);
  vi.mocked(syncThisDevice).mockResolvedValue(undefined);
  vi.mocked(isAndroidApp).mockReturnValue(true);
  vi.mocked(notificationPermission).mockReturnValue('default');
});
afterEach(() => vi.restoreAllMocks());

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ActivateNotifications />
      </MemoryRouter>
    </QueryClientProvider>,
  );

it('un toque pide el permiso, enciende todos los avisos y deja el móvil registrado', async () => {
  vi.mocked(enablePush).mockImplementation(async () => {
    vi.mocked(notificationPermission).mockReturnValue('granted');
    return true;
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }));
  expect(await screen.findByRole('heading', { name: 'Avisos activados' })).toBeInTheDocument();
  expect(setPushPreferences).toHaveBeenCalledExactlyOnceWith({
    remindersEnabled: true,
    memberJoinedEnabled: true,
    matchdayFinishedEnabled: true,
    pokerEnabled: true,
    boardGamesEnabled: true,
  });
  await waitFor(() => expect(syncThisDevice).toHaveBeenCalledExactlyOnceWith('clave'));
});

it('con los avisos ya activados solo registra el móvil y lo dice', async () => {
  vi.mocked(fetchPushConfig).mockResolvedValue({
    ...config,
    remindersEnabled: true,
    matchdayFinishedEnabled: true,
  });
  vi.mocked(notificationPermission).mockReturnValue('granted');
  show();
  expect(await screen.findByRole('heading', { name: 'Avisos activados' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Activar avisos' })).not.toBeInTheDocument();
  await waitFor(() => expect(syncThisDevice).toHaveBeenCalled());
  expect(setPushPreferences).not.toHaveBeenCalled();
});

it('con solo algunos avisos encendidos ofrece encender los que faltan', async () => {
  vi.mocked(fetchPushConfig).mockResolvedValue({ ...config, remindersEnabled: true });
  vi.mocked(notificationPermission).mockReturnValue('granted');
  show();
  expect(await screen.findByRole('button', { name: 'Activar avisos' })).toBeInTheDocument();
});

it('con los avisos apagados en el móvil abre sus ajustes', async () => {
  vi.mocked(notificationPermission).mockReturnValue('denied');
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir los ajustes' }));
  expect(openAppNotificationSettings).toHaveBeenCalledOnce();
  expect(enablePush).not.toHaveBeenCalled();
});

it('en el navegador de Android lleva a la app en vez de activar los de Chrome', async () => {
  vi.mocked(isAndroidApp).mockReturnValue(false);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 14)');
  show();
  expect(await screen.findByRole('button', { name: 'Abrir en la app' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Activar avisos' })).not.toBeInTheDocument();
});
