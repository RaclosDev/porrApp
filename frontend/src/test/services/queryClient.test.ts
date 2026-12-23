import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/apiError';
import { queryClient, shouldRetryQuery } from '../../services/queryClient';

describe('shouldRetryQuery', () => {
  it.each([429, 400, 401, 403, 404, 409, 410, 422])(
    'no repite un %i: no puede mejorar',
    (status) => {
      expect(shouldRetryQuery(0, new ApiError(status, 'No'))).toBe(false);
    },
  );

  it.each([0, 408, 500, 502, 503, 504])('repite un %i una vez', (status) => {
    expect(shouldRetryQuery(0, new ApiError(status, 'Fallo'))).toBe(true);
    expect(shouldRetryQuery(1, new ApiError(status, 'Fallo'))).toBe(false);
  });

  it('repite un fallo que no es del servidor (red, código) una vez', () => {
    expect(shouldRetryQuery(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetryQuery(1, new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('queryClient', () => {
  const attempts = async (status: number) => {
    const queryFn = vi.fn().mockRejectedValue(new ApiError(status, 'Fallo'));
    await queryClient
      .fetchQuery({ queryKey: ['retry-test', status], queryFn, retryDelay: 0, staleTime: 0 })
      .catch(() => undefined);
    queryClient.removeQueries({ queryKey: ['retry-test', status] });
    return queryFn.mock.calls.length;
  };

  it('una consulta que recibe un 404 se pide una sola vez', async () => {
    expect(await attempts(404)).toBe(1);
  });

  it('una consulta que recibe un 503 se repite una vez', async () => {
    expect(await attempts(503)).toBe(2);
  });
});
