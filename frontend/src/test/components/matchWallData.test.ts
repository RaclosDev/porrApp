import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  fetchRows,
  formatWhen,
  shortRound,
  snapshotRows,
  toCards,
  wallKeys,
  wallNote,
} from '../../components/landing/matchWallData';

const match = (
  id: number,
  date: string,
  status = 'SCHEDULED',
  fight: { order: number } | null = null,
) => ({
  id,
  home: `Local ${id}`,
  away: `Visitante ${id}`,
  homeTeamLogo: null,
  awayTeamLogo: null,
  homeScore: status === 'FINISHED' ? 1 : null,
  awayScore: status === 'FINISHED' ? 0 : null,
  date,
  round: 'Jornada 6',
  status,
  finished: status === 'FINISHED',
  displayClock: null,
  fight,
});

describe('muro de la portada', () => {
  it('pone la competición de la página arriba y cuenta cuáles salen', () => {
    expect(wallKeys('nba')).toEqual(['nba', 'laliga', 'premier', 'ufc', 'nfl']);
    expect(wallKeys('ufc')).toEqual(['ufc', 'laliga', 'premier', 'champions', 'nba']);
    expect(wallNote(wallKeys().slice(0, 4))).toBe(
      'Partidos reales de LaLiga, la Premier, la UFC y la Champions',
    );
  });

  it('solo el fútbol lleva 1 X 2', () => {
    expect(toCards('nba', [match(1, '2026-12-10T21:00:00+01:00')])[0].signs).toBe(false);
    expect(toCards('laliga', [match(1, '2026-12-10T21:00:00+01:00')])[0].signs).toBe(true);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('pide los escudos a 64 px y las caras de luchador a 96 px', () => {
    const crest = { ...match(1, '2026-12-10T21:00:00+01:00') };
    crest.homeTeamLogo = 'https://a.espncdn.com/i/teamlogos/soccer/500/86.png' as never;
    const face = { ...match(2, '2026-12-10T21:00:00+01:00', 'SCHEDULED', { order: 1 }) };
    face.awayTeamLogo = 'https://a.espncdn.com/i/headshots/mma/players/full/1.png' as never;
    expect(toCards('laliga', [crest])[0].home.logo).toContain('&w=64&h=64');
    expect(toCards('ufc', [face])[0].away.logo).toMatch(/&w=96$/);
  });

  it('acorta la ronda: jornada y velada de la UFC', () => {
    expect(shortRound('Jornada 16')).toBe('J16');
    expect(shortRound('UFC 335: Oliveira vs. Lopes')).toBe('UFC 335');
  });

  it('pone la fecha en hora de España', () => {
    expect(formatWhen('2026-12-12T14:00:00+01:00')).toBe('sáb 12 dic · 14:00');
    expect(formatWhen(null)).toBe('');
  });

  it('ordena los partidos por fecha y quita los cancelados', () => {
    const cards = toCards('champions', [
      match(2, '2026-12-10T21:00:00+01:00'),
      match(1, '2026-12-09T21:00:00+01:00', 'FINISHED'),
      match(3, '2026-12-09T18:45:00+01:00', 'CANCELLED'),
    ]);
    expect(cards.map((card) => card.id)).toEqual([1, 2]);
    expect(cards[0]).toMatchObject({ round: 'J6', state: 'final', label: 'Champions' });
  });

  it('las peleas van en el orden del cartel: la estelar, al final', () => {
    const cards = toCards('ufc', [
      match(1, '2026-12-13T03:00:00+01:00', 'SCHEDULED', { order: 1 }),
      match(13, '2026-12-12T23:00:00+01:00', 'SCHEDULED', { order: 13 }),
      match(5, '2026-12-13T01:00:00+01:00', 'SCHEDULED', { order: 5 }),
    ]);
    expect(cards.map((card) => card.id)).toEqual([13, 5, 1]);
  });

  it('la foto guardada da las cinco filas con partidos (la quinta, solo en el móvil)', () => {
    const rows = snapshotRows();
    expect(rows.map((row) => row.key)).toEqual(['laliga', 'premier', 'ufc', 'champions', 'nba']);
    for (const row of rows) expect(row.cards.length).toBeGreaterThan(0);
  });

  it('si la API falla, cada fila se queda con la foto', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')));
    const rows = snapshotRows();
    expect(await fetchRows(rows)).toEqual(rows);
  });
});
