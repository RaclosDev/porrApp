import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import MatchStatsCard from '../../components/insights/MatchStatsCard';
import type { MatchStats } from '../../types/api';

const match = {
  matchId: 1,
  round: 'Jornada 1',
  matchDate: null,
  homeTeam: 'Betis',
  awayTeam: 'Sevilla',
  homeTeamLogo: null,
  awayTeamLogo: null,
  finished: true,
  live: false,
  homeScore: 0,
  awayScore: 1,
  predictions: 4,
  homeWins: 1,
  draws: 0,
  awayWins: 3,
  topScores: [],
  exactHits: 0,
  signHits: 3,
} as MatchStats;

describe('MatchStatsCard', () => {
  it.each([
    [3_600_000, 'Cerrado'],
    [-60_000, 'Empezado'],
  ])('cerrado y sin terminar, a %i ms de su hora dice «%s»', (ms, text) => {
    const matchDate = new Date(Date.now() + ms).toISOString();
    render(<MatchStatsCard match={{ ...match, finished: false, matchDate }} members={6} />);
    expect(screen.getByRole('article')).toHaveTextContent(text);
  });

  it('en fútbol reparte 1X2', () => {
    render(<MatchStatsCard match={match} members={6} />);
    expect(screen.getByText('Gana local')).toBeInTheDocument();
    expect(screen.getByText('Empate')).toBeInTheDocument();
    expect(screen.getByText('0 - 1')).toBeInTheDocument();
    expect(screen.getByRole('article')).toHaveTextContent('Exacto 0 · Signo 3');
  });

  it('sin empate dice quién gana por su nombre y no habla de resultados exactos', () => {
    render(<MatchStatsCard match={match} members={6} twoWay />);
    const card = screen.getByRole('article');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Betis'),
      expect.stringMatching(/Sevilla.*es el resultado/),
    ]);
    expect(card).not.toHaveTextContent(/Empate|local|visitante|Exacto/);
    expect(card).toHaveTextContent('Aciertan 3');
  });

  it('una pelea no enseña el marcador interno', () => {
    render(<MatchStatsCard match={match} members={6} twoWay fight />);
    expect(screen.queryByText('0 - 1')).toBeNull();
    expect(screen.getByText(/Sevilla.*✓/)).toBeInTheDocument();
  });

  it('en superviviente no cuenta aciertos: un empate puede valer', () => {
    render(<MatchStatsCard match={match} members={6} twoWay survivor />);
    expect(screen.getByRole('article')).not.toHaveTextContent('Aciertan');
  });
});
