import { afterEach, expect, it, vi } from 'vitest';
import { newRequestId } from '../../utils/requestId';

afterEach(() => vi.unstubAllGlobals());

it('sin randomUUID (Safari antiguo) también da un UUID válido', () => {
  const real = globalThis.crypto;
  vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });

  expect(newRequestId()).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  expect(newRequestId()).not.toBe(newRequestId());
});
