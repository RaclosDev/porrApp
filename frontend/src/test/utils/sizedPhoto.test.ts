import { afterEach, describe, expect, it, vi } from 'vitest';
import { sizedPhoto } from '../../utils/sizedPhoto';

const PHOTO = '/api/users/7/avatar/0123abcd';

afterEach(() => vi.unstubAllGlobals());

describe('sizedPhoto', () => {
  it('pide el lado que cubre lo que se pinta en esta pantalla', () => {
    vi.stubGlobal('devicePixelRatio', 3);
    expect(sizedPhoto(PHOTO, 32)).toBe(`${PHOTO}?s=144`);
    expect(sizedPhoto(PHOTO, 64)).toBe(`${PHOTO}?s=384`);
    expect(sizedPhoto('/api/groups/2/image/ff', 46)).toBe('/api/groups/2/image/ff?s=144');
  });

  it('si ninguna versión llega, pide la original', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    expect(sizedPhoto(PHOTO, 300)).toBe(PHOTO);
  });

  it('no toca las fotos de otros sitios, las incrustadas ni la falta de foto', () => {
    for (const url of ['https://example.test/a.jpg', 'data:image/png;base64,AA', '/demo/a.jpg'])
      expect(sizedPhoto(url, 32)).toBe(url);
    expect(sizedPhoto(null, 32)).toBeNull();
  });
});
