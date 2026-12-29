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

it('al predecir dice el cierre del servidor, no la hora del partido, y con algo cerrado, el próximo', () => {
  const open = rounds.map((round) => ({
    ...round,
    ties: round.ties.map((tie) => ({ ...tie, winner: null })),
  }));
  const board = (locked: number[]) => (
    <KnockoutDrawBoard
      rounds={open}
      matches={[leg(1), leg(2), leg(3), leg(4)]}
      logos={{}}
      picks={[[null, null]]}
      onPick={() => {}}
      isLocked={(_, tie) => locked.includes(tie)}
      nextLockAt="2027-02-15T21:00:00+01:00"
    />
  );
  const { rerender } = render(board([]));
  expect(screen.getByRole('status')).toHaveTextContent(/^Cierra .*15 feb/);
  rerender(board([0]));
  expect(screen.getByRole('status')).toHaveTextContent(/^Próximo cierre .*15 feb/);
  rerender(board([0, 1]));
  expect(screen.getByRole('status')).toHaveTextContent('Cerrada.');
});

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

it('sin fecha dice solo que está por confirmar', () => {
  const open = [{ ...rounds[0], ties: rounds[0].ties.map((tie) => ({ ...tie, winner: null })) }];
  const undated = [1, 2, 3, 4].map((id) => leg(id, { date: null }));
  const board = (onPick?: () => void) => (
    <KnockoutDrawBoard rounds={open} matches={undated} logos={{}} onPick={onPick} />
  );
  const { rerender } = render(board(() => {}));
  expect(screen.getByRole('status')).toHaveTextContent(/^Fecha por confirmar$/);
  rerender(board());
  expect(screen.getByRole('status')).toHaveTextContent(/^Fecha por confirmar$/);
});
