import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  holdPasskeyCeremony,
  replenishPasskeyCeremony,
  resetPasskeyCeremonyForTests,
  takePendingPasskeyCeremony,
  takeReadyPasskeyCeremony,
} from '../../services/passkeyCeremony';
import { startPasskeyLogin } from '../../services/api';
import {
  useConditionalPasskey,
  usePasskeyAutoSignIn,
  usePasskeyButton,
} from '../../hooks/usePasskeyAutoSignIn';

const signIn = vi.hoisted(() => vi.fn());
const device = vi.hoisted(() => ({ opensAutomatically: true }));

vi.mock('../../services/api', () => ({
  startPasskeyLogin: vi.fn(),
  whenSessionRestored: vi.fn(() => null),
}));
vi.mock('../../hooks/useGoogleSignIn', () => ({ usePasskeySignIn: () => signIn }));
vi.mock('../../utils/webauthn', () => ({
  passkeysSupported: () => true,
  passkeysNeedTap: () => false,
  conditionalPasskeysAvailable: () => Promise.resolve(true),
}));
vi.mock('../../utils/passkeyPrompt', () => ({
  shouldOpenPasskeyAutomatically: () => device.opensAutomatically,
}));

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let issued = 0;
const ceremony = (n: number) => ({ requestId: `reto-${n}`, options: { challenge: `c${n}` } });

beforeEach(() => {
  issued = 0;
  device.opensAutomatically = true;
  signIn.mockReset();
  signIn.mockResolvedValue(false);
  vi.mocked(startPasskeyLogin).mockImplementation(() => {
    issued += 1;
    return Promise.resolve(ceremony(issued) as never);
  });
});

afterEach(() => {
  resetPasskeyCeremonyForTests();
  vi.useRealTimers();
});

describe('reto de la llave de acceso compartido', () => {
  it('varios que lo mantienen listo comparten una sola petición', async () => {
    const stopA = holdPasskeyCeremony();
    const stopB = holdPasskeyCeremony();
    await tick();
    expect(startPasskeyLogin).toHaveBeenCalledTimes(1);
    await takePendingPasskeyCeremony().then((taken) => expect(taken?.requestId).toBe('reto-1'));
    stopA();
    stopB();
  });

  it('un reto sirve para un solo intento: al gastarlo, el siguiente es otro', async () => {
    const stop = holdPasskeyCeremony();
    const first = await takePendingPasskeyCeremony();
    expect(first?.requestId).toBe('reto-1');
    // Gastado: no se puede volver a tomar el mismo.
    expect(takeReadyPasskeyCeremony()).toBeUndefined();
    replenishPasskeyCeremony();
    const second = await takePendingPasskeyCeremony();
    expect(second?.requestId).toBe('reto-2');
    stop();
  });

  it('tomar el listo pide otro para el siguiente intento mientras algo lo mantiene', async () => {
    const stop = holdPasskeyCeremony();
    await takePendingPasskeyCeremony();
    replenishPasskeyCeremony();
    await tick();
    const taken = takeReadyPasskeyCeremony();
    expect(taken?.requestId).toBe('reto-2');
    // Y al tomarlo, otro más para el intento siguiente.
    await tick();
    expect(startPasskeyLogin).toHaveBeenCalledTimes(3);
    stop();
  });

  it('sin nadie que lo mantenga no pide nada ni guarda nada', async () => {
    expect(await takePendingPasskeyCeremony()).toBeUndefined();
    replenishPasskeyCeremony();
    expect(takeReadyPasskeyCeremony()).toBeUndefined();
    expect(startPasskeyLogin).not.toHaveBeenCalled();
  });

  it('al soltarlo todo se descarta el reto sin usar y se deja de renovar', async () => {
    vi.useFakeTimers();
    const stop = holdPasskeyCeremony();
    await vi.advanceTimersByTimeAsync(0);
    stop();
    expect(takeReadyPasskeyCeremony()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(startPasskeyLogin).toHaveBeenCalledTimes(1);
  });

  it('un reto que llega cuando ya nadie lo espera no se guarda', async () => {
    const stop = holdPasskeyCeremony();
    stop();
    await tick();
    expect(takeReadyPasskeyCeremony()).toBeUndefined();
  });

  it('lo renueva antes de que caduque en el servidor', async () => {
    vi.useFakeTimers();
    const stop = holdPasskeyCeremony();
    await vi.advanceTimersByTimeAsync(4 * 60_000 + 10);
    expect(startPasskeyLogin).toHaveBeenCalledTimes(2);
    expect(takeReadyPasskeyCeremony()?.requestId).toBe('reto-2');
    stop();
  });

  it('un reto sin identificador no se guarda', async () => {
    vi.mocked(startPasskeyLogin).mockResolvedValue({ options: {} } as never);
    const stop = holdPasskeyCeremony();
    expect(await takePendingPasskeyCeremony()).toBeUndefined();
    stop();
  });

  it('si la petición falla, no hay reto y quien lo pide se las arregla solo', async () => {
    vi.mocked(startPasskeyLogin).mockRejectedValue(new Error('sin red'));
    const stop = holdPasskeyCeremony();
    expect(await takePendingPasskeyCeremony()).toBeUndefined();
    stop();
  });
});

describe('la pantalla de acceso con botón de llave y apertura automática', () => {
  it('pide un solo reto al abrirse y la apertura automática usa ese', async () => {
    let requestsWhenOpened = -1;
    signIn.mockImplementation(() => {
      requestsWhenOpened = vi.mocked(startPasskeyLogin).mock.calls.length;
      return Promise.resolve(true);
    });
    renderHook(() => {
      const button = usePasskeyButton(true);
      usePasskeyAutoSignIn(true);
      return button;
    });
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    expect(requestsWhenOpened).toBe(1);
    expect(signIn).toHaveBeenCalledWith({
      automatic: true,
      ceremony: expect.objectContaining({ requestId: 'reto-1' }),
    });
  });

  it('si se cierra la llave que se abrió sola, el botón tiene otro reto para el siguiente intento', async () => {
    const { result } = renderHook(() => {
      const button = usePasskeyButton(true);
      usePasskeyAutoSignIn(true);
      return button;
    });
    // Cierran la llave que se abrió sola (devuelve false): se pide otro reto para el botón.
    await waitFor(() => expect(startPasskeyLogin).toHaveBeenCalledTimes(2));
    await tick();

    signIn.mockResolvedValue(true);
    await act(async () => {
      await result.current.signIn();
    });
    // El toque gasta el segundo reto: nunca el que ya usó la apertura automática.
    expect(signIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ ceremony: expect.objectContaining({ requestId: 'reto-2' }) }),
    );
  });

  describe('en un dispositivo donde la llave se ofrece en el autocompletado del email', () => {
    beforeEach(() => {
      device.opensAutomatically = false;
    });

    it('el autocompletado y el botón comparten un solo reto', async () => {
      let requestsWhenOffered = -1;
      signIn.mockImplementation(() => {
        requestsWhenOffered = vi.mocked(startPasskeyLogin).mock.calls.length;
        return new Promise(() => {});
      });
      const { result } = renderHook(() => {
        useConditionalPasskey(true);
        return usePasskeyButton(true);
      });
      await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
      expect(requestsWhenOffered).toBe(1);
      expect(signIn).toHaveBeenCalledWith(
        expect.objectContaining({
          conditional: true,
          ceremony: expect.objectContaining({ requestId: 'reto-1' }),
        }),
      );

      // Tocar el botón antes de elegir en el autocompletado usa ese mismo reto, que aún no se ha usado.
      signIn.mockResolvedValue(true);
      await act(async () => {
        await result.current.signIn();
      });
      expect(signIn).toHaveBeenLastCalledWith(
        expect.objectContaining({ ceremony: expect.objectContaining({ requestId: 'reto-1' }) }),
      );
    });

    it('si el autocompletado llega a firmar con el reto sin entrar, el botón no lo reutiliza', async () => {
      signIn.mockResolvedValueOnce(false);
      const { result } = renderHook(() => {
        useConditionalPasskey(true);
        return usePasskeyButton(true);
      });
      await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(startPasskeyLogin).toHaveBeenCalledTimes(2));
      await tick();

      signIn.mockResolvedValue(true);
      await act(async () => {
        await result.current.signIn();
      });
      expect(signIn).toHaveBeenLastCalledWith(
        expect.objectContaining({ ceremony: expect.objectContaining({ requestId: 'reto-2' }) }),
      );
    });
  });

  it('sin botón de llave, la apertura automática pide el suyo como siempre', async () => {
    renderHook(() => usePasskeyAutoSignIn(true));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    expect(startPasskeyLogin).not.toHaveBeenCalled();
    expect(signIn).toHaveBeenCalledWith({ automatic: true, ceremony: undefined });
  });
});
