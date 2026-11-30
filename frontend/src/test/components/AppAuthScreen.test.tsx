import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { NativeGoogleResult } from '../../services/androidGoogleSignIn';

const native = vi.hoisted(() => ({
  available: true,
  pending: null as NativeGoogleResult | null,
  listener: null as (() => void) | null,
  start: vi.fn(),
}));
const googleSignIn = vi.hoisted(() => vi.fn());

vi.mock('../../services/androidGoogleSignIn', () => ({
  nativeGoogleSignInAvailable: () => native.available,
  startNativeGoogleSignIn: native.start,
  takeNativeGoogleResult: () => {
    const result = native.pending;
    native.pending = null;
    return result;
  },
  onNativeGoogleResult: (listener: () => void) => {
    native.listener = listener;
    return () => {
      native.listener = null;
    };
  },
}));

vi.mock('../../hooks/useGoogleSignIn', () => ({
  useGoogleSignIn: () => googleSignIn,
  useAppleSignIn: () => vi.fn(),
  usePasskeySignIn: () => vi.fn(),
}));

vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }: { children: ReactNode }) => children,
  GoogleLogin: () => null,
  useGoogleOneTapLogin: vi.fn(),
}));

import AppAuthScreen from '../../components/AppAuthScreen';

function renderScreen() {
  return render(
    <MemoryRouter>
      <AppAuthScreen />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  native.available = true;
  native.pending = null;
  native.listener = null;
  native.start.mockClear();
  googleSignIn.mockClear();
});

describe('AppAuthScreen con el acceso nativo de Google', () => {
  it('abre el selector de cuentas nativo en lugar del botón de la web', () => {
    const { container } = renderScreen();
    expect(container.querySelector('.fam-google')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));

    expect(native.start).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Continuar con Google' })).toBeDisabled();
  });

  it('entra con el token que devuelve la app', () => {
    native.pending = { credential: 'token' };
    renderScreen();
    expect(googleSignIn).toHaveBeenCalledWith({ credential: 'token' });
  });

  it('si el selector falla, avisa y pasa al botón de Google de la web', async () => {
    const { container } = renderScreen();
    native.pending = { error: 'failed' };
    act(() => native.listener?.());

    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido entrar con Google');
    expect(container.querySelector('.fam-google')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Continuar con Google' })).toBeNull();
  });

  it('las versiones de la app sin acceso nativo siguen con el botón de la web', () => {
    native.available = false;
    const { container } = renderScreen();
    expect(container.querySelector('.fam-google')).not.toBeNull();
    expect(native.listener).not.toBeNull();
  });
});
