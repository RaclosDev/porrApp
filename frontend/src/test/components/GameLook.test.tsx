import { describe, expect, it } from 'vitest';
import { gameLook } from '../../components/board/gameLook';

describe('dibujo de cada juego', () => {
  it('lo saca del nombre, sin mirar acentos ni mayúsculas', () => {
    expect(gameLook('Catán').drawing).toBe('hexes');
    expect(gameLook('CATAN de Lucía').drawing).toBe('hexes');
    expect(gameLook('Mus').drawing).toBe('spanishCard');
    // «Kingdomino» lleva «domino» dentro, y «Musical» empieza por «mus».
    expect(gameLook('Kingdomino').drawing).toBe('castle');
    expect(gameLook('Musical').drawing).not.toBe('spanishCard');
  });

  it('uno desconocido tiene siempre el mismo', () => {
    expect(gameLook('El juego de Pepe')).toEqual(gameLook('el juego de pepe'));
  });
});
