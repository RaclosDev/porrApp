import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import MatchCard from '../../components/Home/dashboard/MatchCard';
import type { Match } from '../../types/api';

const card = (fields: Partial<Match>) =>
  render(
    <MatchCard
      match={
        {
          id: 1,
          home: 'Leones',
          away: 'Tigres',
          finished: true,
          home_score: 2,
          away_score: 2,
          round: 'bracket-1',
          winner: 'Tigres',
          ...fields,
        } as Match
      }
      action="ver el cuadro"
      onOpen={() => {}}
    />,
  );

it('un cruce empatado de un cuadro propio dice quién pasa', () => {
  card({});
  expect(screen.getByText('Pasa Tigres')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /\(Pasa Tigres\)/ })).toBeInTheDocument();
});

it.each([
  ['con ganador en el marcador', { home_score: 1 }],
  ['sin jugar', { finished: false }],
  ['en un partido de grupos', { round: 'group', winner: null }],
])('no lo dice %s', (_, fields) => {
  card(fields);
  expect(screen.queryByText(/^Pasa/)).toBeNull();
});

it('en Copa sigue diciendo los penaltis', () => {
  card({ round: 'sf', displayClock: 'PEN 4-2' });
  expect(screen.getByText('4-2 en penaltis')).toBeInTheDocument();
});
