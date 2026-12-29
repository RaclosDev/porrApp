import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import TopScorersPanel from '../../components/Home/TopScorersPanel';
import type { TopScorer } from '../../types/api';

const scorers = (...goals: number[]) =>
  goals.map((n, i) => ({ playerId: `${i}`, name: `Jugador ${i}`, goals: n })) as TopScorer[];

it('dice cuántos empatados no caben en el pichichi', () => {
  const { rerender } = render(<TopScorersPanel topScorers={scorers(5, 5, 5, 5, 5, 5, 4)} />);
  expect(screen.getByText('y 2 más con 5 goles')).toBeInTheDocument();

  rerender(<TopScorersPanel topScorers={scorers(3, 2, 1, 1, 1)} />);
  expect(screen.getByText('y 1 más con 1 gol')).toBeInTheDocument();

  rerender(<TopScorersPanel topScorers={scorers(5, 4, 3, 2, 1)} />);
  expect(screen.queryByText(/más con/)).toBeNull();
});
