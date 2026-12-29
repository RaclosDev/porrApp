import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import ProfileSettingsModal from '../../components/ProfileSettingsModal';
import {
  deleteMyAccount,
  exportMyData,
  fetchAccountDeletion,
  updateMyProfile,
} from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import type { ProfileResponse } from '../../types/api';

vi.mock('../../services/api', () => ({
  updateMyProfile: vi.fn(),
  uploadMyAvatar: vi.fn(),
  deleteMyAvatar: vi.fn(),
  completeProfileSetup: vi.fn(),
  deleteMyAccount: vi.fn(),
  fetchAccountDeletion: vi.fn().mockResolvedValue({ leagues: [] }),
  exportMyData: vi.fn(),
  fetchPasskeys: vi.fn().mockResolvedValue([]),
  startPasskeyRegistration: vi.fn(),
  finishPasskeyRegistration: vi.fn(),
  deletePasskey: vi.fn(),
  fetchPushConfig: vi.fn().mockResolvedValue({
    publicKey: null,
    remindersEnabled: true,
    memberJoinedEnabled: true,
    matchdayFinishedEnabled: true,
    pokerEnabled: true,
    boardGamesEnabled: true,
  }),
  setPushPreferences: vi.fn(),
}));

it('blocks name editing and Escape while the profile update is pending', async () => {
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  let finish!: (profile: ProfileResponse) => void;
  vi.mocked(updateMyProfile).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={onClose} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const name = screen.getByLabelText('Nombre público');
  fireEvent.change(name, { target: { value: 'Ana nueva' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(name).toBeDisabled();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  finish({ status: 'success', participantName: 'Ana nueva', avatarUrl: null });
  await waitFor(() => expect(name).toBeEnabled());
  expect(name).toHaveValue('Ana nueva');
});

it('recargar con el nombre a medias pide confirmación; al completar el perfil, no', () => {
  const reloadAsks = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  for (const onboarding of [false, true]) {
    const { unmount } = render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <ProfileSettingsModal onClose={vi.fn()} onboarding={onboarding} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(reloadAsks()).toBe(false);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Ana nueva' } });
    expect(reloadAsks()).toBe(!onboarding);
    unmount();
  }
});

it('borra la cuenta solo tras confirmar y cierra la sesión', async () => {
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  vi.mocked(deleteMyAccount).mockResolvedValue({ status: 'success' });
  const logout = vi.fn();
  useAppStore.setState({ logout });
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={onClose} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta' }));
  expect(deleteMyAccount).not.toHaveBeenCalled();
  const confirm = screen.getByRole('button', { name: 'Sí, borrar mi cuenta' });
  await waitFor(() => expect(confirm).toBeEnabled());
  expect(screen.queryByText(/También se borra/)).not.toBeInTheDocument();
  fireEvent.click(confirm);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(deleteMyAccount).toHaveBeenCalledTimes(1);
  expect(logout).toHaveBeenCalled();
});

it.each([
  [['Mus'], 'También se borra «Mus», donde solo tú tienes cuenta.'],
  [['Mus', 'Póker'], 'También se borran «Mus» y «Póker», donde solo tú tienes cuenta.'],
  [['A', 'B', 'C', 'D'], 'También se borran «A», «B» y 2 más, donde solo tú tienes cuenta.'],
  [null, 'También se borran las ligas en las que eres el único con cuenta.'],
])('antes de borrar la cuenta dice qué ligas se van con ella: %j', async (leagues, text) => {
  if (leagues) vi.mocked(fetchAccountDeletion).mockResolvedValueOnce({ leagues });
  else vi.mocked(fetchAccountDeletion).mockRejectedValueOnce(new Error('500'));
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={vi.fn()} section="account" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta' }));
  expect(await screen.findByText(text)).toBeInTheDocument();
});

it('si no se puede borrar la cuenta, acerca el motivo y el foco vuelve al botón', async () => {
  let fail!: () => void;
  vi.mocked(deleteMyAccount).mockReturnValueOnce(
    new Promise((_, reject) => (fail = () => reject(new Error('Cede antes estas ligas: Mus')))),
  );
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={vi.fn()} section="account" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta' }));
  const confirm = screen.getByRole('button', { name: 'Sí, borrar mi cuenta' });
  await waitFor(() => expect(confirm).toBeEnabled());
  confirm.focus();
  fireEvent.click(confirm);
  await waitFor(() => expect(confirm).toBeDisabled());
  // El navegador quita el foco de un botón apagado; jsdom, no.
  confirm.blur();
  await act(async () => fail());

  const reason = await screen.findByText('Cede antes estas ligas: Mus');
  expect(confirm).toHaveFocus();
  expect(scrollIntoView.mock.contexts.at(-1)).toContainElement(reason);
});

it('descarga una copia de los datos propios en JSON', async () => {
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  vi.mocked(exportMyData).mockResolvedValue({ profile: { participantName: 'Ana' } });
  const createObjectURL = vi.fn(() => 'blob:datos');
  const revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={vi.fn()} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Descargar mis datos' }));
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(exportMyData).toHaveBeenCalledOnce();
  expect(createObjectURL).toHaveBeenCalledOnce();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:datos');
  click.mockRestore();
});

it('abierto desde «Avisos», lleva el foco a la sección de avisos', async () => {
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={vi.fn()} section="reminders" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const reminders = screen.getByRole('region', { name: 'Avisos' });
  expect(reminders).toHaveFocus();
  expect(scrollIntoView).toHaveBeenCalled();
  // Sin claves de push en el servidor la sección sigue ahí y lo dice.
  expect(await screen.findByText('Los avisos no están disponibles ahora mismo.')).toBeVisible();
});

it('abierto desde «Ajustes de cuenta», el foco se queda en el diálogo', () => {
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={vi.fn()} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(screen.getByRole('dialog', { name: 'Ajustes de cuenta' })).toHaveFocus();
  expect(screen.getByRole('tab', { name: 'Perfil' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByLabelText('Nombre público')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Avisos' })).not.toBeInTheDocument();
});

it('separa los ajustes en pestañas y se mueve entre ellas con las flechas', () => {
  // jsdom no tiene WebAuthn: sin llaves de acceso no aparece la pestaña «Acceso».
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={vi.fn()} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
    'Perfil',
    'Avisos',
    'Cuenta',
  ]);
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Perfil' }), { key: 'ArrowRight' });
  expect(screen.getByRole('tab', { name: 'Avisos' })).toHaveFocus();
  expect(screen.getByRole('region', { name: 'Avisos' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Nombre público')).not.toBeInTheDocument();
});

it('cierra la sesión desde la pestaña Cuenta', () => {
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  const onClose = vi.fn();
  const onLogout = vi.fn();
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={onClose} onLogout={onLogout} section="account" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
  expect(onClose).toHaveBeenCalled();
  expect(onLogout).toHaveBeenCalled();
});

it('cancelar el borrado de la cuenta devuelve el foco a su botón', () => {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={vi.fn()} section="account" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const ask = screen.getByRole('button', { name: 'Borrar mi cuenta' });
  ask.focus();
  fireEvent.click(ask);
  const cancel = screen.getByRole('button', { name: 'Cancelar' });
  expect(cancel).toHaveFocus();
  fireEvent.click(cancel);
  expect(screen.getByRole('button', { name: 'Borrar mi cuenta' })).toHaveFocus();
});

it('un nombre de una letra dice cuál es el mínimo', () => {
  useAppStore.setState({ userName: 'Ana', userId: '1' });
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProfileSettingsModal onClose={vi.fn()} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const input = screen.getByLabelText('Nombre público');
  expect(screen.queryByText('Mínimo 2 caracteres.')).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: 'A' } });
  expect(screen.getByText('Mínimo 2 caracteres.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
});
