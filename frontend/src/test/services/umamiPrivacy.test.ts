import indexHtml from '../../../index.html?raw';
import { hidePrivateCodes, installUmamiPrivacy } from '../../services/umamiPrivacy';

describe('lo que recibe Umami', () => {
  it.each([
    ['https://porrapp.app/join/ABC123', 'https://porrapp.app/join/codigo'],
    ['/join/ABC123?de=whatsapp', '/join/codigo?de=whatsapp'],
    ['https://porrapp.app/resumen/abc-def?vista', 'https://porrapp.app/resumen/codigo?vista'],
    ['https://porrapp.app/ver/abc-def', 'https://porrapp.app/ver/codigo'],
    ['/t/3f0a', '/t/codigo'],
    ['/marcador/unirse/QWERTY', '/marcador/unirse/codigo'],
    ['/tabla', '/tabla'],
    ['https://otra.web/algo', 'https://otra.web/algo'],
  ])('%s sale como %s', (url, sent) => expect(hidePrivateCodes(url)).toBe(sent));

  it('la etiqueta quita el fragmento, no frena el arranque y llama al filtro', () => {
    const tag = /<script[^>]*cloud\.umami\.is[^>]*>/.exec(indexHtml)![0];
    expect(tag).toContain('data-exclude-hash="true"');
    expect(tag).toMatch(/\sasync\s/);
    expect(tag).not.toMatch(/\sdefer\s/);

    installUmamiPrivacy();
    const name = /data-before-send="(\w+)"/.exec(tag)![1];
    const hook = (window as unknown as Record<string, (type: string, payload: object) => object>)[
      name
    ];
    expect(hook('event', { url: '/join/ABC123', referrer: '/ver/x', website: 'w' })).toEqual({
      url: '/join/codigo',
      referrer: '/ver/codigo',
      website: 'w',
    });
  });
});
