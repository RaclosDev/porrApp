import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shareOrDownload } from '../../utils/shareImage';

const blob = new Blob(['png'], { type: 'image/png' });

describe('shareOrDownload', () => {
  let click: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:imagen');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    click.mockRestore();
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');
  });

  const withShare = (share: () => Promise<void>, canShare = true) => {
    Object.defineProperty(navigator, 'share', { value: vi.fn(share), configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => canShare, configurable: true });
  };

  it('comparte el archivo con su título si el navegador comparte archivos', async () => {
    withShare(() => Promise.resolve());
    expect(await shareOrDownload(blob, 'tarjeta.png', 'Catán')).toBe('shared');
    expect(navigator.share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Catán' }));
    expect(click).not.toHaveBeenCalled();
  });

  it('si el usuario cierra el menú no descarga nada', async () => {
    withShare(() => Promise.reject(new DOMException('cerrado', 'AbortError')));
    expect(await shareOrDownload(blob, 'tarjeta.png')).toBe('cancelled');
    expect(click).not.toHaveBeenCalled();
  });

  it('un segundo toque con el menú abierto no descarga nada', async () => {
    withShare(() => Promise.reject(new DOMException('ya abierto', 'InvalidStateError')));
    expect(await shareOrDownload(blob, 'tarjeta.png')).toBe('cancelled');
    expect(click).not.toHaveBeenCalled();
  });

  it('descarga si no se pueden compartir archivos o el navegador se niega', async () => {
    expect(await shareOrDownload(blob, 'tarjeta.png')).toBe('downloaded');
    withShare(() => Promise.reject(new Error('no permitido')));
    expect(await shareOrDownload(blob, 'tarjeta.png')).toBe('downloaded');
    withShare(() => Promise.resolve(), false);
    expect(await shareOrDownload(blob, 'tarjeta.png')).toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(3);
  });
});
