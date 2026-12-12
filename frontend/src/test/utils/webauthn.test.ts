import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  base64UrlToBuffer,
  cancelPendingPasskey,
  bufferToBase64Url,
  createPasskey,
  deviceName,
  getPasskey,
  isPasskeyCancel,
  passkeyButtonLabel,
  passkeysNeedTap,
} from '../../utils/webauthn';

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

afterEach(() => {
  vi.unstubAllGlobals();
});

it('round-trips binary data through base64url without padding', () => {
  const data = bytes(0xfb, 0xff, 0x00, 0x10);
  const encoded = bufferToBase64Url(data);

  expect(encoded).toBe('-_8AEA');
  expect(new Uint8Array(base64UrlToBuffer(encoded))).toEqual(new Uint8Array(data));
});

describe('createPasskey', () => {
  it('decodes the server options and encodes the new key for the server', async () => {
    const create = vi.fn().mockResolvedValue({
      type: 'public-key',
      id: 'AQI',
      rawId: bytes(1, 2),
      response: {
        clientDataJSON: bytes(3),
        attestationObject: bytes(4),
        getTransports: () => ['internal'],
      },
      getClientExtensionResults: () => ({ credProps: { rk: true } }),
    });
    vi.stubGlobal('navigator', { credentials: { create } });

    const json = await createPasskey({
      publicKey: {
        challenge: 'BQY',
        user: { id: 'Bw', name: 'ana@example.com', displayName: 'Ana' },
        excludeCredentials: [{ type: 'public-key', id: 'CA' }],
      },
    });

    const options = create.mock.calls[0][0].publicKey;
    expect(new Uint8Array(options.challenge)).toEqual(new Uint8Array([5, 6]));
    expect(new Uint8Array(options.user.id)).toEqual(new Uint8Array([7]));
    expect(options.user.name).toBe('ana@example.com');
    expect(new Uint8Array(options.excludeCredentials[0].id)).toEqual(new Uint8Array([8]));
    expect(json).toEqual({
      type: 'public-key',
      id: 'AQI',
      rawId: 'AQI',
      response: { clientDataJSON: 'Aw', attestationObject: 'BA', transports: ['internal'] },
      clientExtensionResults: { credProps: { rk: true } },
    });
  });
});

describe('getPasskey', () => {
  it('signs the challenge and sends back the user handle', async () => {
    const get = vi.fn().mockResolvedValue({
      type: 'public-key',
      id: 'AQI',
      rawId: bytes(1, 2),
      response: {
        clientDataJSON: bytes(3),
        authenticatorData: bytes(4),
        signature: bytes(5),
        userHandle: bytes(6),
      },
      getClientExtensionResults: () => ({}),
    });
    vi.stubGlobal('navigator', { credentials: { get } });

    const json = await getPasskey({ publicKey: { challenge: 'CQ', userVerification: 'required' } });

    const options = get.mock.calls[0][0].publicKey;
    expect(new Uint8Array(options.challenge)).toEqual(new Uint8Array([9]));
    // Sin lista de llaves: el dispositivo ofrece las que tenga de este sitio.
    expect(options.allowCredentials).toBeUndefined();
    expect(json.response).toEqual({
      clientDataJSON: 'Aw',
      authenticatorData: 'BA',
      signature: 'BQ',
      userHandle: 'Bg',
    });
    expect(get.mock.calls[0][0].mediation).toBeUndefined();
  });

  it('can offer the passkeys in the email autofill and be cancelled', async () => {
    const get = vi.fn(
      ({ signal }: { signal: AbortSignal; mediation?: string }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    );
    vi.stubGlobal('navigator', { credentials: { get } });
    const controller = new AbortController();

    const pending = getPasskey(
      { publicKey: { challenge: 'CQ' } },
      { conditional: true, signal: controller.signal },
    );
    controller.abort(new DOMException('cancelada', 'AbortError'));

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(get.mock.calls[0][0].mediation).toBe('conditional');
  });

  it('cancels the request in progress before asking again, so Safari does not hang', async () => {
    const signals: AbortSignal[] = [];
    const get = vi.fn(
      ({ signal }: { signal: AbortSignal; mediation?: string }) =>
        new Promise((_, reject) => {
          signals.push(signal);
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    vi.stubGlobal('navigator', { credentials: { get } });

    const first = getPasskey({ publicKey: { challenge: 'CQ' } }, { conditional: true });
    const second = getPasskey({ publicKey: { challenge: 'CQ' } });

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    // El navegador recibe la nueva en el mismo momento, sin esperas intermedias.
    expect(get).toHaveBeenCalledTimes(2);
    cancelPendingPasskey();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('gives up on a system dialog that never answers', async () => {
    vi.useFakeTimers();
    const get = vi.fn(
      ({ signal }: { signal: AbortSignal; mediation?: string }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    );
    vi.stubGlobal('navigator', { credentials: { get } });

    const pending = getPasskey({ publicKey: { challenge: 'CQ' } });
    const settled = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(2 * 60_000);

    await settled;
    vi.useRealTimers();
  });
});

describe('passkeysNeedTap', () => {
  it.each([
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      true,
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
      true,
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      true,
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      false,
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
      false,
    ],
  ])('%s → %s', (userAgent, expected) => {
    expect(passkeysNeedTap(userAgent)).toBe(expected);
  });
});

it.each([
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'Entrar con Face ID o Touch ID'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Entrar con huella o llave de acceso'],
  ['curl/8', 'Entrar con huella o llave de acceso'],
])('labels the passkey button for the device: %s', (userAgent, label) => {
  expect(passkeyButtonLabel(userAgent)).toBe(label);
});

it('treats a cancelled system dialog as a cancel, not as an error', () => {
  expect(isPasskeyCancel(new DOMException('cancelado', 'NotAllowedError'))).toBe(true);
  expect(isPasskeyCancel(new DOMException('cancelada', 'AbortError'))).toBe(true);
  expect(isPasskeyCancel(new DOMException('otra', 'InvalidStateError'))).toBe(false);
  expect(isPasskeyCancel(new Error('red'))).toBe(false);
});

it.each([
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Android'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Mac'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Windows'],
  ['curl/8', 'Llave de acceso'],
])('names a new key after the device: %s', (userAgent, name) => {
  expect(deviceName(userAgent)).toBe(name);
});
