import { describe, expect, it } from 'vitest';
import { nightCard } from '../../components/board/boardCards';
import type { NightHistory } from '../../services/endpoints/board';

const night = (statuses: string[]) =>
  ({
    playedOn: '2026-12-05',
    title: null,
    matches: statuses.map((status, id) => ({ id, status })),
    scores: [{ playerId: 1, name: 'Luis', leaguePoints: 5, wins: 2, played: 2 }],
  }) as unknown as NightHistory;

describe('imagen de la noche', () => {
  it('con una partida abierta aún va ganando, y solo cuentan las terminadas', () => {
    const card = nightCard('Liga', night(['FINISHED', 'FINISHED', 'PLAYING']));
    expect(card.headline).toBe('Va ganando la noche Luis');
    expect(card.subtitle).toContain('2 partidas');
  });

  it('con todas terminadas, la gana', () => {
    expect(nightCard('Liga', night(['FINISHED'])).headline).toBe('Gana la noche Luis');
  });
});
