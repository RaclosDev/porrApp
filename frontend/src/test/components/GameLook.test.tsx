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

  it('cada juego conocido tiene el suyo, no el de su familia', () => {
    const names = ['Mus', 'Tute', 'Brisca', 'Escoba', 'Uno', 'Magic: The Gathering', 'Monopoly'];
    const marks = names.map((name) => gameLook(name).mark);
    expect(marks.every(Boolean)).toBe(true);
    expect(new Set(marks).size).toBe(names.length);
    // «Gin Rummy» no es «Rummy», ni «Kill Team» cualquier Warhammer.
    expect(gameLook('Gin Rummy').mark).not.toBe(gameLook('Rummy').mark);
    expect(gameLook('Warhammer: Kill Team').mark).toBe(gameLook('Kill Team').mark);
  });

  it('uno desconocido tiene siempre el mismo', () => {
    expect(gameLook('El juego de Pepe')).toEqual(gameLook('el juego de pepe'));
  });
});
