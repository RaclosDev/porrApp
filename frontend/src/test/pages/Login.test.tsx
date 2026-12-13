import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import Login from '../../pages/Login';
import { useAppContext } from '../../context/AppContext';
import { appContext } from '../context/fixtures';

vi.mock('../../context/AppContext', () => ({ useAppContext: vi.fn() }));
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

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/registro" element={<Login intent="signup" />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  localStorage.clear();
  vi.mocked(useAppContext).mockReturnValue(appContext({ isAuthenticated: false }));
});

it('shows the email form with password-manager friendly fields', () => {
  renderAt('/login');
  expect(screen.getByRole('heading', { name: 'Entra en PorrApp' })).toBeInTheDocument();
  expect(screen.getByLabelText(/^email$/i)).toHaveAttribute(
    'autocomplete',
    expect.stringContaining('username'),
  );
  expect(screen.getByLabelText(/^contraseña$/i)).toHaveAttribute(
    'autocomplete',
    'current-password',
  );
});

it('sends a signed-in user to the requested internal route', () => {
  vi.mocked(useAppContext).mockReturnValue(appContext({ isAuthenticated: true, userName: 'Ana' }));
  renderAt('/login?redirect=%2Fcrear-liga');
  expect(screen.getByTestId('where')).toHaveTextContent('/crear-liga');
});

it('ignores an external redirect', () => {
  vi.mocked(useAppContext).mockReturnValue(appContext({ isAuthenticated: true, userName: 'Ana' }));
  renderAt('/login?redirect=https%3A%2F%2Fevil.com');
  expect(screen.getByTestId('where')).toHaveTextContent('/');
});

it('prefers a pending invitation', () => {
  localStorage.setItem('pendingJoinCode', 'ABC');
  vi.mocked(useAppContext).mockReturnValue(appContext({ isAuthenticated: true, userName: 'Ana' }));
  renderAt('/login?redirect=%2Fcrear-liga');
  expect(screen.getByTestId('where')).toHaveTextContent('/join/ABC');
});

it('opens the same door on /registro as on /login: one «Continuar», no switching', () => {
  renderAt('/registro?redirect=%2Fcrear-liga');
  expect(screen.getByRole('heading', { name: 'Entra en PorrApp' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Continuar$/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Crea una gratis' })).toBeNull();
});

it('sends a new account from /registro to create the league', () => {
  vi.mocked(useAppContext).mockReturnValue(appContext({ isAuthenticated: true, userName: 'Ana' }));
  renderAt('/registro?redirect=%2Fcrear-liga');
  expect(screen.getByTestId('where')).toHaveTextContent('/crear-liga');
});

it('uses the common access card: legal links and the demo below the card', () => {
  renderAt('/login');
  const title = screen.getByRole('heading', { level: 1, name: 'Entra en PorrApp' });
  const card = title.closest('.fam-access');
  expect(card).not.toBeNull();
  expect(card).toHaveTextContent('Si es tu primera vez, se crea tu cuenta.');
  expect(card).toHaveTextContent('Al continuar aceptas las condiciones de uso y la privacidad.');
  expect(screen.getByRole('link', { name: 'condiciones de uso' })).toHaveAttribute(
    'href',
    '/aviso-legal',
  );
  expect(screen.getByRole('link', { name: 'privacidad' })).toHaveAttribute('href', '/privacidad');
  const demo = screen.getByRole('link', { name: 'Probar la demo sin registrarte' });
  expect(card).not.toContainElement(demo);
  expect(screen.queryByText(/te está esperando/)).toBeNull();
});
