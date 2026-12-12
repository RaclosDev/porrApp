import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { NativeGoogleResult } from '../../services/androidGoogleSignIn';

const native = vi.hoisted(() => ({
  available: true,
  pending: null as NativeGoogleResult | null,
  listener: null as (() => void) | null,
  start: vi.fn(),
}));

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

vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }: { children: ReactNode }) => children,
  GoogleLogin: () => null,
}));

import SocialSignInButtons from '../../components/SocialSignInButtons';

const onGoogleSuccess = vi.fn();
const onGoogleError = vi.fn();

function renderButtons() {
  return render(
    <SocialSignInButtons
      onGoogleSuccess={onGoogleSuccess}
      onGoogleError={onGoogleError}
      onApple={vi.fn()}
    />,
  );
}

beforeEach(() => {
  native.available = true;
  native.pending = null;
  native.listener = null;
  native.start.mockClear();
  onGoogleSuccess.mockClear();
  onGoogleError.mockClear();
});

describe('Google en la app de Google Play', () => {
  it('abre el selector de cuentas nativo en lugar del botón de la web', () => {
    const { container } = renderButtons();
    expect(container.querySelector('.fam-google')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));

    expect(native.start).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Continuar con Google' })).toBeDisabled();
  });

  it('entra con el token que devuelve la app', () => {
    native.pending = { credential: 'token' };
    renderButtons();
    expect(onGoogleSuccess).toHaveBeenCalledWith({ credential: 'token' });
  });

  it('si el selector falla, avisa y pasa al botón de Google de la web', () => {
    const { container } = renderButtons();
    native.pending = { error: 'unavailable' };
    act(() => native.listener?.());

    expect(onGoogleError).toHaveBeenCalledWith(expect.stringContaining('no está disponible'));
    expect(container.querySelector('.fam-google')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Continuar con Google' })).toBeNull();
  });

  it('sin selector nativo (web o apps antiguas) sigue el botón de la web', () => {
    native.available = false;
    const { container } = renderButtons();
    expect(container.querySelector('.fam-google')).not.toBeNull();
    expect(native.listener).not.toBeNull();
  });
});
