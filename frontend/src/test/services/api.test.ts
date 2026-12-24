import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getAuthToken,
  setAuthToken,
  fetchTournamentStandings,
  fetchMatches,
  joinGroup,
  PREDICTION_SAVED_EVENT,
  submitMatchdayPredictions,
} from '../../services/api';
import { hasStoredSession } from '../../services/sessionHint';
import {
  ApiError,
  isApiError,
  NETWORK_ERROR_MESSAGE,
  UNREACHABLE_ERROR_MESSAGE,
  TIMEOUT_ERROR_MESSAGE,
} from '../../services/apiError';

describe('api.ts service', () => {
  beforeEach(() => {
    localStorage.clear();
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('guarda el access token solo en memoria', () => {
    expect(getAuthToken()).toBeNull();

    setAuthToken('my-secret-jwt-token');
    expect(getAuthToken()).toBe('my-secret-jwt-token');
    expect(Object.values(localStorage)).not.toContain('my-secret-jwt-token');
    expect(hasStoredSession()).toBe(true);

    setAuthToken(null);
    expect(getAuthToken()).toBeNull();
    expect(hasStoredSession()).toBe(false);
  });

  it('adjunta la cabecera Authorization: Bearer cuando el token existe', async () => {
    setAuthToken('valid-jwt-token-xyz');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ group: 'A', teams: [] }],
    });
    vi.stubGlobal('fetch', mockFetch);

    const standings = await fetchTournamentStandings(2);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledOptions] = mockFetch.mock.calls[0];
    expect(calledUrl).toBe('/api/competitions/2/tournament/standings');
    expect(calledOptions.headers).toHaveProperty('Authorization', 'Bearer valid-jwt-token-xyz');
    expect(standings).toEqual([{ group: 'A', teams: [] }]);
  });

  it('una respuesta sin cuerpo (204 o 200 vacío) no falla al leerla', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(submitMatchdayPredictions(5, [])).resolves.toBeUndefined();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 200 })));
    await expect(submitMatchdayPredictions(5, [])).resolves.toBeUndefined();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"saved":2}', { status: 200 })));
    await expect(submitMatchdayPredictions(5, [])).resolves.toEqual({ saved: 2 });
  });

  it('avisa en window al guardar predicciones, y solo si se guardan', async () => {
    const saved = vi.fn();
    window.addEventListener(PREDICTION_SAVED_EVENT, saved);
    try {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
      await submitMatchdayPredictions(5, []);
      expect(saved).toHaveBeenCalledTimes(1);

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({}) }),
      );
      await expect(submitMatchdayPredictions(5, [])).rejects.toThrow();
      expect(saved).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(PREDICTION_SAVED_EVENT, saved);
    }
  });

  it('construye la URL con competitionId para fetchMatches', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    });
    vi.stubGlobal('fetch', mockFetch);

    await fetchMatches(7);

    expect(mockFetch).toHaveBeenCalledWith('/api/matches?competitionId=7', expect.anything());
  });

  it('lanza un error si la respuesta HTTP no es ok (4xx/5xx)', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    });
    vi.stubGlobal('fetch', mockFetch);

    await expect(fetchTournamentStandings(2)).rejects.toThrow('Error del servidor (404)');
  });

  it.each([
    [404, 'Grupo no encontrado o código inválido'],
    [500, 'El servidor no responde ahora mismo. Inténtalo de nuevo en un momento.'],
    [429, 'Demasiados intentos seguidos. Espera un momento y vuelve a probar.'],
  ])('al unirse, un %i solo culpa al código si el servidor lo rechaza', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status }));

    await expect(joinGroup('ABC123')).rejects.toThrow(message);
  });

  it('explica un fallo del servidor sin cuerpo con palabras, no con el código', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    await expect(fetchMatches(7)).rejects.toThrow('El servidor no responde ahora mismo');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    await expect(fetchMatches(7)).rejects.toThrow('No tienes permiso para hacer esto.');
  });

  it('mantiene la sesión ante un 403 de una liga y muestra el motivo', async () => {
    setAuthToken('test-token');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ error: 'No perteneces a esta liga' }),
      }),
    );
    await expect(fetchTournamentStandings(2)).rejects.toThrow('No perteneces a esta liga');
    expect(getAuthToken()).toBe('test-token');
  });

  it('un 401 antiguo no cierra una sesión nueva', async () => {
    setAuthToken('old-test-token');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => {
        setAuthToken('new-test-token');
        return { ok: false, status: 401, json: async () => ({}) };
      }),
    );
    await expect(fetchTournamentStandings(2)).rejects.toThrow('La sesión ha cambiado');
    expect(getAuthToken()).toBe('new-test-token');
  });

  it('caduca la sesión cuando el token actual recibe un 401', async () => {
    setAuthToken('expired-test-token');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    await expect(fetchTournamentStandings(2)).rejects.toThrow('Tu sesión ha caducado');
    expect(getAuthToken()).toBeNull();
  });

  it('lanza un ApiError con el código HTTP', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ error: 'No perteneces a esta liga' }),
      }),
    );
    const err = await fetchTournamentStandings(2).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
    expect(isApiError(err, 403)).toBe(true);
    expect(isApiError(err, 404)).toBe(false);
  });

  it('con red, un fallo de conexión no dice «Sin conexión»; sin red, sí', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const err = await fetchTournamentStandings(2).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.message).toBe(UNREACHABLE_ERROR_MESSAGE);

    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(fetchTournamentStandings(2)).rejects.toThrow(NETWORK_ERROR_MESSAGE);
    onLine.mockRestore();
  });

  it('distingue el tiempo de espera agotado de la falta de red', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('timed out', 'TimeoutError')),
    );
    await expect(fetchTournamentStandings(2)).rejects.toThrow(TIMEOUT_ERROR_MESSAGE);
  });

  it('pasa siempre una señal con tiempo de espera', async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', mockFetch);
    await fetchTournamentStandings(2);
    expect(mockFetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
