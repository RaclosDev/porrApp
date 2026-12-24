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

it('con marcador, cada uno lleva el suyo; sin esa regla o sin haberlo dado, nada', () => {
  const voter = (userId: number, name: string, homeScore?: number, awayScore?: number) => ({
    userId,
    name,
    avatarUrl: null,
    homeScore,
    awayScore,
  });
  const home = [
    voter(1, 'Ana', 10, 0),
    voter(2, 'Bea'),
    voter(3, 'Zoe', 2, 1),
    voter(4, 'Leo', 1, 0),
  ];
  const sheet = (scorePick: boolean) => (
    <MatchVotersModal
      voters={{ matchId: 1, home, draw: [], away: [], scorePick }}
      homeTeam="Alfa"
      awayTeam="Beta"
      onClose={vi.fn()}
    />
  );
  const rows = () =>
    screen.getAllByRole('listitem').map((row) =>
      [...row.children]
        .slice(1)
        .map((part) => part.textContent)
        .join(''),
    );
  const { rerender } = render(sheet(true));
  expect(rows()).toEqual(['ZoeTú2-1', 'Leo1-0', 'Ana10-0', 'Bea']);
  rerender(sheet(false));
  expect(rows()).toEqual(['ZoeTú', 'Ana', 'Bea', 'Leo']);
});

it('en un deporte sin empate no sale «Empate», aunque la liga sea por jornadas', () => {
  const ana = { userId: 1, name: 'Ana', avatarUrl: null };
  render(
    <MatchVotersModal
      voters={{ matchId: 1, home: [ana], draw: [], away: [], twoWay: true }}
      homeTeam="Topuria"
      awayTeam="Makhachev"
      onClose={vi.fn()}
    />,
  );
  expect(screen.queryByText('Empate')).not.toBeInTheDocument();
});
