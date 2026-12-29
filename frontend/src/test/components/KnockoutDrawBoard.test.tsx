import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import KnockoutDrawBoard from '../../components/knockout/KnockoutDrawBoard';
import { useAppStore } from '../../store/useAppStore';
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

it('al recargar o volver atrás sigue en la ronda elegida; al entrar de nuevo, en la suya', () => {
  const two = [...rounds, { round: 'r16', drawn: false, expectedTies: 1, ties: [] }];
  const board = () => {
    cleanup();
    render(<KnockoutDrawBoard rounds={two as KnockoutRound[]} matches={[]} logos={{}} />);
    return screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-selected'));
  };
  useAppStore.setState({ activeGroupId: '7' });
  window.history.replaceState(null, '');
  expect(board()).toEqual(['true', 'false']);
  fireEvent.click(screen.getAllByRole('tab')[1]);
  expect(board()).toEqual(['false', 'true']);
  window.history.replaceState(null, '');
  expect(board()).toEqual(['true', 'false']);
});

describe('con la primera ronda de la NBA casi acabada y series de la siguiente ya abiertas', () => {
  const nba = [
    {
      round: 'r16',
      drawn: true,
      expectedTies: 2,
      bestOf: 7,
      ties: [
        { home: 'Celtics', away: 'Heat', winner: 'Celtics', matchIds: [1] },
        { home: 'Cavaliers', away: 'Raptors', winner: null, matchIds: [2] },
      ],
    },
    {
      round: 'qf',
      drawn: true,
      expectedTies: 2,
      bestOf: 7,
      ties: [{ home: 'Knicks', away: 'Celtics', winner: null, matchIds: [3] }],
    },
    {
      round: 'sf',
      drawn: true,
      expectedTies: 1,
      bestOf: 7,
      ties: [{ home: 'Spurs', away: 'Thunder', winner: null, matchIds: [4] }],
    },
  ] as KnockoutRound[];
  const board = (picks: (string | null)[][], onPick?: () => void, nextLockAt?: string) => (
    <KnockoutDrawBoard
      rounds={nba}
      matches={[]}
      logos={{}}
      picks={picks}
      onPick={onPick}
      isLocked={(round) => round === 0}
      nextLockAt={nextLockAt}
    />
  );
  const open = () => screen.getByRole('tab', { selected: true }).textContent;
  beforeEach(() => {
    useAppStore.setState({ activeGroupId: '7' });
    window.history.replaceState(null, '');
  });

  it('se abre donde queda algo por elegir y lo marca; en Resultados, la que está en juego', () => {
    render(board([[], [null], ['Spurs']], () => {}));
    expect(open()).toContain('Semis conf.');
    expect(screen.getAllByRole('img', { name: 'por completar' })).toHaveLength(1);
    cleanup();
    render(board([[], ['Knicks'], ['Spurs']], () => {}));
    expect(open()).toBe('1.ª ronda');
    cleanup();
    render(board([]));
    expect(open()).toBe('1.ª ronda');
  });

  it('manda la ronda elegida a mano, y al completar una se sigue en ella', () => {
    const { rerender } = render(board([[], [null], [null]], () => {}));
    fireEvent.click(screen.getByRole('button', { name: /Knicks/ }));
    rerender(board([[], ['Knicks'], [null]], () => {}));
    expect(open()).toBe('Semis conf.');
    fireEvent.click(screen.getByRole('tab', { name: '1.ª ronda' }));
    rerender(board([[], [null], [null]], () => {}));
    expect(open()).toBe('1.ª ronda');
  });

  it('una serie dice su cierre, que con margen es antes de empezar', () => {
    render(board([[], [null], [null]], () => {}, '2027-04-20T21:00:00+02:00'));
    expect(screen.getByRole('status')).toHaveTextContent(/^Cierra .*20 abr.*Falta 1 por decidir/);
  });

  it('con una sola serie por conocer dice «Falta 1»', () => {
    render(board([[], [null], [null]], () => {}));
    expect(screen.getByRole('status')).toHaveTextContent('Falta 1 por decidir.');
  });
});
