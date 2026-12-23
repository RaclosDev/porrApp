import { Suspense } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isChunkLoadError,
  lazyPage,
  reloadForMissingRoute,
  reloadForStaleChunk,
  resetChunkReloadForTests,
} from '../../services/chunkReload';

const reload = vi.fn();
const originalLocation = window.location;

describe('recarga por trozo obsoleto tras un despliegue', () => {
  beforeEach(() => {
    reload.mockClear();
    sessionStorage.clear();
    resetChunkReloadForTests();
    Object.defineProperty(window, 'location', {
      value: { ...originalLocation, reload },
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', { value: originalLocation, configurable: true });
    vi.useRealTimers();
  });

  it('reconoce el fallo de carga en Chrome, Firefox y Safari, y nada más', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://porrapp.app/assets/Stats-Bc0Mxj7c.js',
        ),
      ),
    ).toBe(true);
    expect(
      isChunkLoadError(new TypeError('error loading dynamically imported module: /assets/a.js')),
    ).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('x is undefined'))).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });

  it('recarga una vez y no vuelve a hacerlo hasta pasado el margen', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-09T09:00:00Z'));

    expect(reloadForStaleChunk()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // La página recargada empieza sin el indicador en memoria, pero sessionStorage sigue.
    resetChunkReloadForTests();
    vi.setSystemTime(new Date('2026-11-09T09:00:10Z'));
    expect(reloadForStaleChunk()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date('2026-11-09T09:01:00Z'));
    expect(reloadForStaleChunk()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('la pantalla diferida recarga en vez de fallar cuando su trozo ya no existe', async () => {
    const Stats = lazyPage<() => null>(() =>
      Promise.reject(
        new TypeError('Failed to fetch dynamically imported module: /assets/Stats-old.js'),
      ),
    );
    render(
      <Suspense fallback={<p>Cargando</p>}>
        <Stats />
      </Suspense>,
    );

    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Cargando')).toBeInTheDocument();
  });

  it('sin conexión no recarga: espera a que vuelva y pide el trozo otra vez', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const load = vi
      .fn()
      .mockRejectedValueOnce(
        new TypeError('Failed to fetch dynamically imported module: /assets/Stats.js'),
      )
      .mockResolvedValue({ default: () => <p>Estadísticas</p> });
    const Stats = lazyPage<() => React.JSX.Element>(load);
    render(
      <Suspense fallback={<p>Sin red</p>}>
        <Stats />
      </Suspense>,
    );
    await waitFor(() => expect(onlineManager.isOnline()).toBe(false));
    expect(screen.getByText('Sin red')).toBeInTheDocument();

    online.mockReturnValue(true);
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText('Estadísticas')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    online.mockRestore();
  });

  it('si lo que faltó sin red fue la hoja de estilos, recarga al volver', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const load = vi
      .fn()
      .mockRejectedValue(new Error('Unable to preload CSS for /assets/PokerLeague.css'));
    const Poker = lazyPage<() => null>(load);
    render(
      <Suspense fallback={<p>Sin red</p>}>
        <Poker />
      </Suspense>,
    );
    await waitFor(() => expect(onlineManager.isOnline()).toBe(false));
    expect(reload).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(load).toHaveBeenCalledTimes(1);
    online.mockRestore();
  });

  it('una dirección de la API que ya no existe recarga una vez, y no otra vez seguida', async () => {
    reloadForMissingRoute();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

    resetChunkReloadForTests();
    reloadForMissingRoute();
    await Promise.resolve();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('antes de recargar espera a que el service worker nuevo tome el control', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    let takeControl = () => {};
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: () => Promise.resolve({ update, installing: {}, waiting: null }),
        addEventListener: (_type: string, listener: () => void) => {
          takeControl = listener;
        },
      },
    });
    try {
      reloadForMissingRoute();
      await waitFor(() => expect(update).toHaveBeenCalled());
      expect(reload).not.toHaveBeenCalled();
      takeControl();
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    } finally {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });
});
