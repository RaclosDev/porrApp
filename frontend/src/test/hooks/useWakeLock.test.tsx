import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useWakeLock } from '../../hooks/useWakeLock';

const release = vi.fn(async () => {});
const request = vi.fn(async () => ({ released: false, release }));

beforeEach(() => {
  vi.useFakeTimers();
  release.mockClear();
  request.mockClear();
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'wakeLock');
});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('suelta la pantalla tras un rato sin tocar nada, la recupera con un toque y la suelta al salir', async () => {
  const { rerender } = renderHook(({ on }) => useWakeLock(on, 1000), {
    initialProps: { on: false },
  });
  expect(request).not.toHaveBeenCalled();
  rerender({ on: true });
  await wait(900);
  document.dispatchEvent(new Event('pointerdown'));
  await wait(900);
  expect(release).not.toHaveBeenCalled();
  await wait(200);
  expect(release).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new Event('pointerdown'));
  await wait(0);
  expect(request).toHaveBeenCalledTimes(2);
  rerender({ on: false });
  expect(release).toHaveBeenCalledTimes(2);
});

it('sin límite de rato no se suelta sola', async () => {
  renderHook(() => useWakeLock(true));
  await wait(60 * 60_000);
  expect(request).toHaveBeenCalledTimes(1);
  expect(release).not.toHaveBeenCalled();
});
