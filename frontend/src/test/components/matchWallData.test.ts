import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  currentRound,
  fetchRows,
  formatWhen,
  shortRound,
  snapshotRows,
  toCards,
} from '../../components/landing/matchWallData';

const match = (id: number, round: string, date: string, status = 'SCHEDULED', score = false) => ({
  id,
  home: `Local ${id}`,
  away: `Visitante ${id}`,
  homeTeamLogo: null,
  awayTeamLogo: null,
  homeScore: score ? 1 : null,
  awayScore: score ? 0 : null,
  date,
  round,
  status,
  finished: status === 'FINISHED',
  displayClock: null,
});

const NOW = Date.parse('2026-12-11T12:00:00+01:00');

describe('muro de la portada', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('acorta la ronda: jornada y velada de la UFC', () => {
    expect(shortRound('Jornada 16')).toBe('J16');
    expect(shortRound('UFC 335: Oliveira vs. Lopes')).toBe('UFC 335');
  });

  it('pone la fecha en hora de España', () => {
    expect(formatWhen('2026-12-12T14:00:00+01:00')).toBe('sáb 12 dic · 14:00');
    expect(formatWhen(null)).toBe('');
  });

  it('enseña la ronda que empieza esta semana, con lo ya jugado de ella', () => {
    const radar = {
      live: [],
      last: [
        match(1, 'Jornada 16', '2026-12-10T21:00:00+01:00', 'FINISHED', true),
        match(2, 'Jornada 15', '2026-12-07T21:00:00+01:00', 'FINISHED', true),
      ],
      next: [
        match(3, 'Jornada 16', '2026-12-12T14:00:00+01:00'),
        match(4, 'Jornada 16', '2026-12-12T16:00:00+01:00', 'CANCELLED'),
      ],
    };
    expect(currentRound(radar, NOW).map((m) => m.id)).toEqual([1, 3]);
  });

  it('si la próxima ronda queda lejos, enseña la última jugada', () => {
    const radar = {
      live: [],
      last: [match(1, 'Jornada 6', '2026-12-09T21:00:00+01:00', 'FINISHED', true)],
      next: [match(2, 'Jornada 7', '2027-01-19T21:00:00+01:00')],
    };
    const cards = toCards('Champions', radar, NOW);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ round: 'J6', state: 'final', label: 'Champions' });
    expect(cards[0].home.score).toBe('1');
  });

  it('la foto guardada da las cuatro filas con partidos', () => {
    const rows = snapshotRows(NOW);
    expect(rows.map((row) => row.key)).toEqual(['laliga', 'premier', 'ufc', 'champions']);
    for (const row of rows) expect(row.cards.length).toBeGreaterThan(0);
  });

  it('si la API falla, cada fila se queda con la foto', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')));
    const rows = snapshotRows(NOW);
    expect(await fetchRows(rows, NOW)).toEqual(rows);
  });
});
