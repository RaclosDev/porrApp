import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import Login from '../../pages/Login';
import {
  confirmRegistration,
  loginWithPasskey,
  loginWithPassword,
  registerWithPassword,
  requestPasswordReset,
  setAuthToken,
  startPasskeyLogin,
} from '../../services/api';
import { getPasskey, passkeysSupported } from '../../utils/webauthn';
import { useAppStore } from '../../store/useAppStore';
import { ApiError } from '../../services/apiError';
import {
  forgetPendingRegistration,
  rememberPendingRegistration,
} from '../../services/pendingRegistration';
import type { LoginResponse } from '../../types/api';

vi.mock('../../services/api', () => ({
  loginWithGoogle: vi.fn(),
  loginWithApple: vi.fn(),
  whenSessionRestored: vi.fn(() => null),
  startPasskeyLogin: vi.fn(),
  loginWithPasskey: vi.fn(),
  loginWithPassword: vi.fn(),
  registerWithPassword: vi.fn(),
  confirmRegistration: vi.fn(),
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
  setAuthToken: vi.fn(),
}));

vi.mock('../../utils/webauthn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/webauthn')>()),
  passkeysSupported: vi.fn(() => true),
  getPasskey: vi.fn(),
}));

/** Fuera de la página de acceso: adónde se fue al entrar. */
function Where() {
  return <span data-testid="path">{useLocation().pathname}</span>;
}

const renderAuthPage = ({
  intent = 'login',
  redirectTo,
}: { intent?: 'login' | 'signup'; redirectTo?: string } = {}) =>
  render(
    <MemoryRouter
      initialEntries={[
        (intent === 'signup' ? '/registro' : '/login') +
          (redirectTo ? `?redirect=${encodeURIComponent(redirectTo)}` : ''),
      ]}
    >
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/registro" element={<Login intent="signup" />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

/** Ha entrado: la página de acceso deja paso al destino. */
const signedInAndLeft = () => waitFor(() => expect(screen.getByTestId('path')).toBeInTheDocument());
const stillOnAuthPage = () => expect(screen.queryByTestId('path')).toBeNull();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  useAppStore.setState({ isAuthenticated: false, userName: '' });
  vi.mocked(passkeysSupported).mockReturnValue(true);
});

it('signs in with a passkey and leaves the page', async () => {
  localStorage.setItem('activeGroupId', '4');
  vi.mocked(startPasskeyLogin).mockResolvedValue({
    requestId: 'req-1',
    options: { publicKey: { challenge: 'AA' } },
  });
  vi.mocked(getPasskey).mockResolvedValue({ id: 'abc' });
  vi.mocked(loginWithPasskey).mockResolvedValue({
    token: 'access',
    userId: 7,
    participantName: 'Ana',
    status: 'login_success',
    lastSelectedGroupId: -1,
    avatarUrl: '',
  });
  renderAuthPage();

  fireEvent.click(screen.getByRole('button', { name: 'Entrar con huella o llave de acceso' }));

  await signedInAndLeft();
  expect(loginWithPasskey).toHaveBeenCalledWith('req-1', { id: 'abc' });
  expect(setAuthToken).toHaveBeenCalledWith('access');
  expect(useAppStore.getState().userName).toBe('Ana');
});

it('stays on the page when the system dialog is cancelled', async () => {
  vi.mocked(startPasskeyLogin).mockResolvedValue({
    requestId: 'req-1',
    options: { publicKey: {} },
  });
  vi.mocked(getPasskey).mockRejectedValue(new DOMException('cancelado', 'NotAllowedError'));
  renderAuthPage();

  fireEvent.click(screen.getByRole('button', { name: 'Entrar con huella o llave de acceso' }));

  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Entrar con huella o llave de acceso' }),
    ).toBeEnabled(),
  );
  expect(loginWithPasskey).not.toHaveBeenCalled();
  stillOnAuthPage();
});

it('has no passkey button where the browser cannot use them', () => {
  vi.mocked(passkeysSupported).mockReturnValue(false);
  renderAuthPage();

  expect(screen.queryByRole('button', { name: 'Entrar con huella o llave de acceso' })).toBeNull();
});

const session: LoginResponse = {
  token: 'access',
  userId: 9,
  participantName: 'marta',
  status: 'login_success',
  lastSelectedGroupId: -1,
  avatarUrl: '',
};

const openEmailForm = () => renderAuthPage();

const fill = (email: string, password: string) => {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: password } });
};

const continueButton = () => screen.getByRole('button', { name: /^Continuar$/ });
/** El servidor no reconoce el email y la contraseña: el mismo 401 haya cuenta o no. */
const unknownAccount = () =>
  vi
    .mocked(loginWithPassword)
    .mockRejectedValue(new ApiError(401, 'Email o contraseña incorrectos.'));

it('is the same door on /login and /registro, with the passkey too', () => {
  renderAuthPage({ intent: 'signup' });

  expect(screen.getByRole('heading', { name: 'Entra en PorrApp' })).toBeInTheDocument();
  expect(continueButton()).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Entrar con huella o llave de acceso' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Crea una gratis' })).toBeNull();
});

it('signs in when the email and password are of an account, without trying to register', async () => {
  vi.mocked(loginWithPassword).mockResolvedValue(session);
  openEmailForm();

  fill(' marta@test.com ', 'una-clave-larga');
  fireEvent.click(continueButton());

  await signedInAndLeft();
  expect(loginWithPassword).toHaveBeenCalledWith('marta@test.com', 'una-clave-larga');
  expect(registerWithPassword).not.toHaveBeenCalled();
});

it('creates the account with the code from the email when there is none, and goes to create the league', async () => {
  unknownAccount();
  vi.mocked(registerWithPassword).mockResolvedValue({ verificationRequired: true });
  vi.mocked(confirmRegistration).mockResolvedValue(session);
  renderAuthPage({ redirectTo: '/crear-liga' });

  fill(' marta@test.com ', 'una-clave-larga');
  fireEvent.click(continueButton());

  expect(await screen.findByRole('heading', { name: 'Revisa tu correo' })).toBeInTheDocument();
  expect(registerWithPassword).toHaveBeenCalledWith('marta@test.com', 'una-clave-larga');
  stillOnAuthPage();

  fireEvent.change(screen.getByLabelText('Código'), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(screen.getByRole('alert')).toHaveTextContent('6 cifras');

  fireEvent.change(screen.getByLabelText('Código'), { target: { value: '123 456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

  await signedInAndLeft();
  expect(confirmRegistration).toHaveBeenCalledWith('marta@test.com', '123456', 'una-clave-larga');
  expect(useAppStore.getState().userName).toBe('marta');
  await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/crear-liga'));
});

it('shows why the code was not accepted', async () => {
  unknownAccount();
  vi.mocked(registerWithPassword).mockResolvedValue({ verificationRequired: true });
  vi.mocked(confirmRegistration).mockRejectedValue(new Error('El código no es correcto.'));
  openEmailForm();

  fill('marta@test.com', 'una-clave-larga');
  fireEvent.click(continueButton());
  fireEvent.change(await screen.findByLabelText('Código'), { target: { value: '000000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('El código no es correcto.');
  stillOnAuthPage();
});

it('creates the account at once when the server has no email configured', async () => {
  unknownAccount();
  vi.mocked(registerWithPassword).mockResolvedValue(session);
  openEmailForm();

  fill('marta@test.com', 'una-clave-larga');
  fireEvent.click(continueButton());

  await signedInAndLeft();
  expect(confirmRegistration).not.toHaveBeenCalled();
});

it('says the password was wrong when, without email configured, the account already exists', async () => {
  unknownAccount();
  vi.mocked(registerWithPassword).mockRejectedValue(new ApiError(409, 'Ya tienes cuenta.'));
  openEmailForm();

  fill('marta@test.com', 'una-clave-larga');
  fireEvent.click(continueButton());

  expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');
  stillOnAuthPage();
});

it('does not try to create an account with a password that is too short', async () => {
  unknownAccount();
  openEmailForm();

  fill('marta@test.com', 'corta');
  fireEvent.click(continueButton());

  expect(await screen.findByRole('alert')).toHaveTextContent('al menos 8 caracteres');
  expect(registerWithPassword).not.toHaveBeenCalled();
});

it('asks for a valid email before sending', () => {
  openEmailForm();

  fill('marta', 'otra-clave');
  fireEvent.click(continueButton());

  expect(screen.getByRole('alert')).toHaveTextContent('email válido');
  expect(loginWithPassword).not.toHaveBeenCalled();
});

it('asks for the reset link with the email already typed and says the same whatever the account', async () => {
  vi.mocked(requestPasswordReset).mockResolvedValue({ message: 'ok' });
  openEmailForm();

  fill(' marta@test.com ', '');
  fireEvent.click(screen.getByRole('button', { name: '¿Has olvidado tu contraseña?' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mandar enlace' }));

  expect(await screen.findByRole('status')).toHaveTextContent('te llegará un correo');
  expect(requestPasswordReset).toHaveBeenCalledWith('marta@test.com');

  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(continueButton()).toBeInTheDocument();
});

it('shows why the reset link could not be sent', async () => {
  vi.mocked(requestPasswordReset).mockRejectedValue(
    new Error('Ahora mismo no se puede recuperar la contraseña por correo.'),
  );
  openEmailForm();

  fireEvent.click(screen.getByRole('button', { name: '¿Has olvidado tu contraseña?' }));
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'marta@test.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Mandar enlace' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('no se puede recuperar');
});

it('shows the server error next to the form when the password is wrong', async () => {
  vi.mocked(loginWithPassword).mockRejectedValue(new Error('Email o contraseña incorrectos.'));
  openEmailForm();

  fill('marta@test.com', 'otra-clave');
  fireEvent.click(continueButton());

  expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');
  expect(loginWithPassword).toHaveBeenCalledWith('marta@test.com', 'otra-clave');
  stillOnAuthPage();
});

it('asks for the passkey on its own when this device already signed in with one', async () => {
  localStorage.setItem('passkey_on_device', '1');
  vi.mocked(startPasskeyLogin).mockResolvedValue({
    requestId: 'req-2',
    options: { publicKey: { challenge: 'AA' } },
  });
  vi.mocked(getPasskey).mockResolvedValue({ id: 'abc' });
  vi.mocked(loginWithPasskey).mockResolvedValue(session);

  renderAuthPage();

  await signedInAndLeft();
  expect(getPasskey).toHaveBeenCalledOnce();
});

it('stops asking on its own after the automatic passkey is cancelled twice', async () => {
  localStorage.setItem('passkey_on_device', '1');
  vi.mocked(startPasskeyLogin).mockResolvedValue({
    requestId: 'req-3',
    options: { publicKey: {} },
  });
  vi.mocked(getPasskey).mockRejectedValue(new DOMException('cancelado', 'NotAllowedError'));

  for (let attempt = 1; attempt <= 3; attempt++) {
    const { unmount } = renderAuthPage();
    await waitFor(() => expect(getPasskey).toHaveBeenCalledTimes(Math.min(attempt, 2)));
    unmount();
  }

  expect(getPasskey).toHaveBeenCalledTimes(2);
  stillOnAuthPage();
});

it('does not ask for a passkey on its own on a device that never used one', async () => {
  renderAuthPage();

  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(getPasskey).not.toHaveBeenCalled();
});

it('does not open the passkey on its own in Safari, where it needs a tap', async () => {
  localStorage.setItem('passkey_on_device', '1');
  const userAgent = vi
    .spyOn(navigator, 'userAgent', 'get')
    .mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    );
  vi.mocked(startPasskeyLogin).mockResolvedValue({
    requestId: 'req-4',
    options: { publicKey: { challenge: 'AA' } },
  });
  renderAuthPage();

  // Va la primera y con el nombre de lo que pide el iPhone.
  const button = await screen.findByRole('button', { name: 'Entrar con Face ID o Touch ID' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(getPasskey).not.toHaveBeenCalled();
  expect(button.compareDocumentPosition(screen.getAllByRole('textbox')[0]) & 4).toBeTruthy();
  userAgent.mockRestore();
});

it('opens the passkey in the same tap with the challenge fetched beforehand', async () => {
  vi.mocked(startPasskeyLogin).mockResolvedValue({
    requestId: 'req-5',
    options: { publicKey: { challenge: 'AA' } },
  });
  vi.mocked(getPasskey).mockResolvedValue({ id: 'abc' });
  vi.mocked(loginWithPasskey).mockResolvedValue(session);
  renderAuthPage();
  await waitFor(() => expect(startPasskeyLogin).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));

  fireEvent.click(screen.getByRole('button', { name: 'Entrar con huella o llave de acceso' }));

  // Sin esperar a nada más: la llave se pide dentro del mismo toque.
  expect(getPasskey).toHaveBeenCalledOnce();
  await signedInAndLeft();
  expect(loginWithPasskey).toHaveBeenCalledWith('req-5', { id: 'abc' });
});

it('cancels a passkey that never answers when the button is tapped again', async () => {
  vi.mocked(startPasskeyLogin).mockResolvedValue({
    requestId: 'req-6',
    options: { publicKey: { challenge: 'AA' } },
  });
  vi.mocked(getPasskey).mockImplementation(
    (_options, { signal } = {}) =>
      new Promise((_, reject) =>
        signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
      ),
  );
  renderAuthPage();

  fireEvent.click(screen.getByRole('button', { name: 'Entrar con huella o llave de acceso' }));
  fireEvent.click(await screen.findByRole('button', { name: /Toca para cancelar/ }));

  expect(
    await screen.findByRole('button', { name: 'Entrar con huella o llave de acceso' }),
  ).toBeInTheDocument();
  expect(loginWithPasskey).not.toHaveBeenCalled();
  stillOnAuthPage();
});

it('tras recargar la página sigue en el paso del código, sin haber guardado la contraseña', async () => {
  vi.mocked(loginWithPassword).mockRejectedValue(new ApiError(401, 'No coinciden.'));
  vi.mocked(registerWithPassword).mockResolvedValue({ verificationRequired: true });
  vi.mocked(confirmRegistration).mockResolvedValue(session);
  const { unmount } = renderAuthPage();
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@ejemplo.es' } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'clave-larga-9' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByLabelText('Código');
  expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('clave-larga-9');

  unmount();
  renderAuthPage();
  expect(screen.getByText('ana@ejemplo.es')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Código'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Escribe la contraseña');
  fireEvent.change(screen.getByLabelText('La contraseña que elegiste'), {
    target: { value: 'clave-larga-9' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

  await signedInAndLeft();
  expect(confirmRegistration).toHaveBeenCalledWith('ana@ejemplo.es', '123456', 'clave-larga-9');
  expect(sessionStorage.getItem('porrapp:registro-pendiente')).toBeNull();
});

it.each([
  [400, 'El código no es correcto. Revísalo en el correo.', 'El código o la contraseña no son'],
  [410, 'El código ha caducado o ya no vale.', 'El código ha caducado'],
])(
  'tras recargar, un %i dice qué puede fallar: el código, la contraseña o que ha caducado',
  async (status, message, shown) => {
    sessionStorage.clear();
    rememberPendingRegistration('ana@ejemplo.es');
    vi.mocked(confirmRegistration).mockRejectedValue(new ApiError(status, message));
    renderAuthPage();
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText('La contraseña que elegiste'), {
      target: { value: 'otra-clave-9' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(shown);
    forgetPendingRegistration();
  },
);
