import { appState, useTournamentData, type AppState } from '../context/leagueDataMock';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import OfficialBracket from '../../pages/OfficialBracket';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

/** Un cruce de dieciseisavos (2.º del A contra 2.º del B) que va 1-0. */
function renderTie(match: { finished: boolean; winner: string | null; displayClock?: string }) {
  appState.mockReturnValue({
    leagueKind: 'groupStage',
    activeGroupId: '1',
    allGames: [
      {
        id: 1,
        home: 'Sudáfrica',
        away: 'Canadá',
        home_score: 1,
        away_score: 0,
        round: 'r32',
        date: '2026-06-28T19:00:00Z',
        ...match,
      },
    ],
  } as unknown as AppState);
  useTournamentData.mockReturnValue({
    groupOdds: {},
    groupStandings: {
      A: { México: { pos: 1 }, Sudáfrica: { pos: 2 } },
      B: { Suiza: { pos: 1 }, Canadá: { pos: 2 } },
    },
  } as never);
  render(<OfficialBracket />, { wrapper: MemoryRouter });
}

it('con el partido en juego nadie está clasificado ni eliminado', () => {
  renderTie({ finished: false, winner: null });
  expect(screen.getAllByText('Sudáfrica').length).toBeGreaterThan(0);
  expect(screen.queryByText('Clas.')).toBeNull();
  expect(screen.queryByText('Elim.')).toBeNull();
  // En octavos sale en cursiva: aún no ha pasado.
  const names = screen
    .getAllByText('Sudáfrica')
    .map((name) => name.closest<HTMLElement>('.team-slot'));
  expect(names.some((slot) => slot?.style.fontStyle === 'italic')).toBe(true);
});

it('al terminar, sí', () => {
  renderTie({ finished: true, winner: 'Sudáfrica' });
  expect(screen.getAllByText('Clas.').length).toBeGreaterThan(0);
  expect(screen.getAllByText('Elim.').length).toBeGreaterThan(0);
});

it('un cruce decidido por penaltis lo dice, con los de quien pasa primero', () => {
  renderTie({ finished: true, winner: 'Canadá', displayClock: 'PEN 3-4' });
  expect(screen.getAllByText('4-3 en penaltis').length).toBeGreaterThan(0);
});
