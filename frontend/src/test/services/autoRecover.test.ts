import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/apiError';
import { startAutoRecover } from '../../services/autoRecover';

let client: QueryClient;
let stop: () => void;
const probe = vi.fn();

/** Una consulta en pantalla. */
const show = (queryFn: () => Promise<unknown>) => {
  const observer = new QueryObserver(client, { queryKey: ['liga'], queryFn });
  return observer.subscribe(() => {});
};
const status = () => client.getQueryState(['liga'])?.status;

beforeEach(() => {
  vi.useFakeTimers();
  probe.mockReset();
  vi.stubGlobal('fetch', probe);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  stop = startAutoRecover(client);
});

afterEach(() => {
  stop();
  client.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('startAutoRecover', () => {
  it('no repite la consulta hasta que el servidor contesta, y entonces la recupera', async () => {
    probe.mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true });
    const load = vi.fn().mockRejectedValueOnce(new ApiError(503, 'caído')).mockResolvedValue('ok');
    show(load);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(probe).toHaveBeenCalledTimes(1);
    // Sin parpadeo: mientras no conteste, la pantalla sigue con su error.
    expect(load).toHaveBeenCalledTimes(1);
    expect(status()).toBe('error');
    await vi.advanceTimersByTimeAsync(8_000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(status()).toBe('success');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('si el nuevo fallo es que ya no es de la liga, la app se entera', async () => {
    probe.mockResolvedValue({ ok: true });
    const load = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(503, 'caído'))
      .mockRejectedValue(new ApiError(403, 'fuera'));
    show(load);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(client.getQueryState(['liga'])?.error).toMatchObject({ status: 403 });
  });

  it('mientras repite no vuelve a «cargando»: lo que se ve no se cambia por el esqueleto', async () => {
    probe.mockResolvedValue({ ok: true });
    const seen = new Set<string>();
    const load = vi.fn().mockRejectedValue(new ApiError(500, 'roto'));
    show(load);
    await vi.advanceTimersByTimeAsync(100);
    const stopWatching = client.getQueryCache().subscribe(() => seen.add(String(status())));
    await vi.advanceTimersByTimeAsync(120_000);
    stopWatching();
    expect(load).toHaveBeenCalledTimes(3);
    expect(seen.has('pending')).toBe(false);
    expect(status()).toBe('error');
  });

  it.each([403, 404])('un %i no se arregla solo: no pregunta', async (code) => {
    show(vi.fn().mockRejectedValue(new ApiError(code, 'no')));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(probe).not.toHaveBeenCalled();
  });

  it('con el cupo agotado espera al menos un minuto, aunque se vuelva a la app', async () => {
    probe.mockResolvedValue({ ok: true });
    show(vi.fn().mockRejectedValueOnce(new ApiError(429, 'cupo')).mockResolvedValue('ok'));
    await vi.advanceTimersByTimeAsync(30_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(29_000);
    expect(probe).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(status()).toBe('success');
  });

  it('al volver a la app pregunta al momento', async () => {
    probe.mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true });
    show(vi.fn().mockRejectedValueOnce(new ApiError(0, 'sin respuesta')).mockResolvedValue('ok'));
    await vi.advanceTimersByTimeAsync(4_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).toBe('success');
  });

  it('con el servidor vivo, una consulta que falla siempre no se repite sin fin', async () => {
    probe.mockResolvedValue({ ok: true });
    const load = vi.fn().mockRejectedValue(new ApiError(500, 'roto'));
    show(load);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('lo que ya no está en pantalla no se pide', async () => {
    const leave = show(vi.fn().mockRejectedValue(new ApiError(503, 'caído')));
    await vi.advanceTimersByTimeAsync(100);
    leave();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(probe).not.toHaveBeenCalled();
  });
});
