import { appState } from '../context/leagueDataMock';
import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MatchVotersModal from '../../components/voters/MatchVotersModal';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(() => ({ userId: '3' }) as never);

it('en la hoja de votos salgo el primero y con «Tú»', () => {
  const voter = (userId: number, name: string) => ({ userId, name, avatarUrl: null });
  render(
    <MatchVotersModal
      voters={{ matchId: 1, home: [voter(1, 'Ana'), voter(3, 'Zoe')], draw: [], away: [] }}
      homeTeam="Alfa"
      awayTeam="Beta"
      onClose={vi.fn()}
    />,
  );

  const rows = within(screen.getByRole('region', { name: '1 · Gana Alfa' })).getAllByRole(
    'listitem',
  );
  expect(rows[0]).toHaveTextContent('ZoeTú');
  expect(rows[1]).not.toHaveTextContent('Tú');
});
