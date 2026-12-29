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

it('en tenis dice la retirada y el W.O. en vez de la hora', () => {
  const tennis = { round: 'r16', winner: null, date: '2027-01-20T10:00:00Z' };
  const { unmount } = card({
    ...tennis,
    home_score: 1,
    away_score: 0,
    displayClock: '6-4 2-1 RET',
  });
  expect(screen.getByText('1 - 0')).toBeInTheDocument();
  expect(screen.getByText('Retirada')).toBeInTheDocument();
  unmount();

  card({ ...tennis, home_score: null, away_score: null, displayClock: 'WO' });
  expect(screen.getByText('W.O.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /\(W\.O\.\)/ })).toBeInTheDocument();
  expect(screen.queryByText(/\d\d:\d\d/)).toBeNull();
});

it('y quién ha ganado, bajo el marcador', () => {
  const tennis = { round: 'r16', winner: 'Tigres' };
  const { unmount } = card({
    ...tennis,
    home_score: 1,
    away_score: 0,
    displayClock: '6-4 2-1 RET',
  });
  expect(screen.getByText('Retirada · gana Tigres')).toBeInTheDocument();
  unmount();

  card({ ...tennis, home_score: null, away_score: null, displayClock: 'WO' });
  expect(screen.getByText('Gana Tigres')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /\(W\.O\., gana Tigres\)/ })).toBeInTheDocument();
});
