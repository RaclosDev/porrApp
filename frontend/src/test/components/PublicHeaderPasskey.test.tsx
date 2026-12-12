import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import PublicHeader from '../../components/landing/PublicHeader';
import { loginWithPasskey, startPasskeyLogin } from '../../services/api';
import { getPasskey, passkeysSupported } from '../../utils/webauthn';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../services/api', () => ({
  whenSessionRestored: vi.fn(() => null),
  startPasskeyLogin: vi.fn(),
  loginWithPasskey: vi.fn(),
  loginWithGoogle: vi.fn(),
  loginWithApple: vi.fn(),
  loginWithPassword: vi.fn(),
  registerWithPassword: vi.fn(),
  confirmRegistration: vi.fn(),
  resetPassword: vi.fn(),
  setAuthToken: vi.fn(),
}));

vi.mock('../../utils/webauthn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/webauthn')>()),
  passkeysSupported: vi.fn(() => true),
  getPasskey: vi.fn(),
}));

/** Dónde acabó y con qué estado. */
function Where() {
  const location = useLocation();
  return (
    <span data-testid="where">
      {location.pathname}
      {(location.state as { passkeyTried?: boolean } | null)?.passkeyTried
        ? ' (llave ya pedida)'
        : ''}
    </span>
  );
}

const renderHeader = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<PublicHeader />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

const ceremony = { requestId: 'req-1', options: { publicKey: { challenge: 'AA' } } };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useAppStore.setState({ isAuthenticated: false, userName: '' });
  vi.mocked(passkeysSupported).mockReturnValue(true);
  vi.mocked(startPasskeyLogin).mockResolvedValue(ceremony);
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('opens the passkey in the same tap on «Iniciar sesión» when this device has one', async () => {
  localStorage.setItem('passkey_on_device', '1');
  vi.mocked(getPasskey).mockResolvedValue({ id: 'abc' });
  vi.mocked(loginWithPasskey).mockResolvedValue({
    token: 'access',
    userId: 7,
    participantName: 'Ana',
    status: 'login_success',
    lastSelectedGroupId: -1,
    avatarUrl: '',
  });
  renderHeader();
  await waitFor(() => expect(startPasskeyLogin).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 10));

  fireEvent.click(screen.getByRole('link', { name: 'Iniciar sesión' }));

  // Dentro del mismo toque, sin esperar al servidor.
  expect(getPasskey).toHaveBeenCalledOnce();
  await waitFor(() => expect(loginWithPasskey).toHaveBeenCalledWith('req-1', { id: 'abc' }));
  expect(useAppStore.getState().userName).toBe('Ana');
});

it('opens the sign-in page without asking again when the passkey is closed', async () => {
  localStorage.setItem('passkey_on_device', '1');
  vi.mocked(getPasskey).mockRejectedValue(new DOMException('cancelado', 'NotAllowedError'));
  renderHeader();
  await waitFor(() => expect(startPasskeyLogin).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 10));

  fireEvent.click(screen.getByRole('link', { name: 'Iniciar sesión' }));

  expect(await screen.findByTestId('where')).toHaveTextContent('/login (llave ya pedida)');
  expect(loginWithPasskey).not.toHaveBeenCalled();
});

it('just opens the sign-in page on a device without a passkey', async () => {
  renderHeader();

  fireEvent.click(screen.getByRole('link', { name: 'Iniciar sesión' }));

  expect(await screen.findByTestId('where')).toHaveTextContent(/^\/login$/);
  expect(startPasskeyLogin).not.toHaveBeenCalled();
  expect(getPasskey).not.toHaveBeenCalled();
});
