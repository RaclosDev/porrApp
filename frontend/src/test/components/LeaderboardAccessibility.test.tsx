import { appState } from '../context/leagueDataMock';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import Leaderboard from '../../pages/Leaderboard';
import { appStateWith, participantScore } from '../context/fixtures';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

describe('Leaderboard accessibility', () => {
  it('exposes focusable sorting controls and the current sort direction', () => {
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '1',
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        leaderboardData: [participantScore({ name: 'Carlos', total: 25 })],
      }),
    );
    const { container } = render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );
    const total = screen.getByRole('button', { name: 'Ordenar por Total' });
    total.focus();
    expect(total).toHaveFocus();
    expect(total.closest('th')).toHaveAttribute('aria-sort', 'descending');
    fireEvent.click(total);
    expect(total.closest('th')).toHaveAttribute('aria-sort', 'ascending');
    const matchday = screen.getByRole('button', { name: 'Ordenar por Puntos de jornada' });
    fireEvent.click(matchday);
    expect(matchday.closest('th')).toHaveAttribute('aria-sort', 'descending');
    expect(total.closest('th')).toHaveAttribute('aria-sort', 'none');
    expect(container.querySelector('#share-image-template')).toHaveAttribute('aria-hidden', 'true');
  });
});
