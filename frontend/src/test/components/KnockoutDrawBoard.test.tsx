import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import KnockoutDrawBoard from '../../components/knockout/KnockoutDrawBoard';
import type { KnockoutRound } from '../../services/api';
import type { Match } from '../../types/api';

const leg = (id: number, fields: Partial<Match> = {}) =>
  ({ id, date: '2027-02-16T21:00:00+01:00', homeScore: null, ...fields }) as Match;

const rounds = [
  {
    round: 'playoff',
    drawn: true,
    expectedTies: 2,
    ties: [
      { home: 'Benfica', away: 'Real Madrid', winner: 'Benfica', matchIds: [1, 2] },
      { home: 'Galatasaray', away: 'Juventus', winner: null, matchIds: [3, 4] },
    ],
  },
] as KnockoutRound[];

it('sin empezar da la fecha; con algo jugado dice «En juego» y cómo se decidió un empate', () => {
  const later = [leg(3), leg(4)];
  const { rerender } = render(
    <KnockoutDrawBoard rounds={rounds} matches={[leg(1), leg(2), ...later]} logos={{}} />,
  );
  expect(screen.getByRole('status')).toHaveTextContent(/^Empieza .*16 feb/);

  rerender(
    <KnockoutDrawBoard
      rounds={rounds}
      matches={[
        leg(1, { finished: true, homeScore: 1, awayScore: 0 }),
        // La vuelta la juega en casa el Real Madrid: 2-4 para el Benfica.
        leg(2, { finished: true, homeScore: 1, awayScore: 0, displayClock: 'PEN 2-4' }),
        ...later,
      ]}
      logos={{}}
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('En juego.');
  expect(screen.getByText('4-2 en penaltis')).toBeInTheDocument();
});
