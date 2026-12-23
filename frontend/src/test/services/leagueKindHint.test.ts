import { beforeEach, describe, expect, it } from 'vitest';
import { LEAGUE_HINT_KEY } from '../../services/sessionHint';
import {
  leagueHintOf,
  readLeagueHint,
  readLeagueNeeds,
  rememberLeagueHint,
} from '../../services/leagueKindHint';
import { LEAGUE_KINDS } from '../../context/leagueKind';

beforeEach(() => localStorage.clear());

describe('leagueHintOf', () => {
  it('no guarda nada mientras no se sabe la clase de la liga', () => {
    expect(leagueHintOf('loading')).toBeNull();
    expect(leagueHintOf('error')).toBeNull();
    expect(leagueHintOf('none')).toBeNull();
  });

  it('distingue póker y juegos de mesa; el resto es «other»', () => {
    expect(leagueHintOf('poker')).toBe('poker');
    expect(leagueHintOf('scoreboard')).toBe('scoreboard');
    const others = LEAGUE_KINDS.filter(
      (kind) => !['loading', 'error', 'none', 'poker', 'scoreboard'].includes(kind),
    );
    for (const kind of others) expect(leagueHintOf(kind)).toBe('other');
  });
});

describe('readLeagueNeeds', () => {
  it('devuelve lo guardado de esa liga y nada de otra', () => {
    const needs = { competitionId: 2, ranking: true, matchdays: true };
    rememberLeagueHint('3', 'other', needs);
    expect(readLeagueNeeds('3')).toEqual({ ...needs, standings: false, ownRound: false });
    expect(readLeagueNeeds('4')).toBeNull();
  });

  it('una pista antigua, sin esos datos, no pide nada', () => {
    rememberLeagueHint('3', 'other');
    expect(readLeagueNeeds('3')).toBeNull();
  });
});

describe('readLeagueHint', () => {
  it('devuelve la pista de la liga que se guardó', () => {
    rememberLeagueHint('3', 'poker');
    expect(readLeagueHint('3')).toBe('poker');
  });

  it('la pista de otra liga no cuenta', () => {
    rememberLeagueHint('3', 'poker');
    expect(readLeagueHint('4')).toBeNull();
  });

  it.each([
    ['no es JSON', 'poker'],
    ['no es un objeto', '7'],
    ['la clase no existe', JSON.stringify({ groupId: '3', kind: 'bracket' })],
    ['el id no es texto', JSON.stringify({ groupId: 3, kind: 'poker' })],
    ['es null', 'null'],
  ])('una pista ilegible (%s) no cuenta', (_why, raw) => {
    localStorage.setItem(LEAGUE_HINT_KEY, raw);
    expect(readLeagueHint('3')).toBeNull();
  });
});
