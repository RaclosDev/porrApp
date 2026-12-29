import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ActivateNotifications from '../../pages/ActivateNotifications';
import { group } from '../context/fixtures';
import { isAndroidApp } from '../../services/androidApp';
import {
  fetchGroupInvitationPreview,
  fetchPushConfig,
  setPushPreferences,
} from '../../services/api';
import { openAppNotificationSettings } from '../../services/nativePush';
import { enablePush, notificationPermission, syncThisDevice } from '../../services/push';

vi.mock('../../services/api', () => ({
  fetchGroupInvitationPreview: vi.fn(),
  fetchPushConfig: vi.fn(),
  setPushPreferences: vi.fn(),
}));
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
  vi.mocked(syncThisDevice).mockResolvedValue(true);
  vi.mocked(isAndroidApp).mockReturnValue(true);
  vi.mocked(notificationPermission).mockReturnValue('default');
});
afterEach(() => vi.restoreAllMocks());

function JoinProbe() {
  const { pathname, state } = useLocation();
  return <p>{`${pathname} ${JSON.stringify(state)}`}</p>;
}

const show = (path = '/activar-avisos') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/join/:code" element={<JoinProbe />} />
          <Route path="*" element={<ActivateNotifications />} />
        </Routes>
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
  expect(enablePush).toHaveBeenCalledExactlyOnceWith('clave', { wait: true });
  // Ya lo ha registrado el botón: no se manda dos veces.
  expect(syncThisDevice).not.toHaveBeenCalled();
});

it('si el dispositivo no queda registrado no dice que están activados y deja reintentar', async () => {
  vi.mocked(enablePush).mockImplementationOnce(async () => {
    vi.mocked(notificationPermission).mockReturnValue('granted');
    throw new Error('Tu navegador no ha podido conectar');
  });
  vi.mocked(enablePush).mockResolvedValue(true);
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }));
  expect(await screen.findByText('Tu navegador no ha podido conectar')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Avisos activados' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByRole('heading', { name: 'Avisos activados' })).toBeInTheDocument();
});

it('la página de los testers en un ordenador pide abrirla en el móvil Android', async () => {
  vi.mocked(isAndroidApp).mockReturnValue(false);
  show('/tester-android');
  expect(await screen.findByText('Abre este enlace en tu móvil Android.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Activar avisos' })).not.toBeInTheDocument();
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

it('si el móvil no queda registrado no dice que los avisos están activados', async () => {
  vi.mocked(fetchPushConfig).mockResolvedValue({
    ...config,
    remindersEnabled: true,
    matchdayFinishedEnabled: true,
  });
  vi.mocked(notificationPermission).mockReturnValue('granted');
  vi.mocked(syncThisDevice).mockResolvedValue(false);
  show();
  expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Avisos activados' })).not.toBeInTheDocument();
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

it('la página de los testers ofrece entrar en la liga del enlace, ya con los avisos activados', async () => {
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue(
    group({ name: 'Liga de revisión', invitationMembers: [{ name: 'Ana', avatarUrl: null }] }),
  );
  vi.mocked(enablePush).mockImplementation(async () => {
    vi.mocked(notificationPermission).mockReturnValue('granted');
    return true;
  });
  show('/tester-android?liga=abcd2345');
  expect(await screen.findByText('Tester de Android')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Unirme a la liga' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Activar avisos' }));
  expect(await screen.findByRole('heading', { name: 'Liga de revisión' })).toBeInTheDocument();
  expect(screen.getByText('Ana ya está dentro')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'Unirme a la liga' }));
  expect(await screen.findByText('/join/ABCD2345 {"accepted":true}')).toBeInTheDocument();
});
