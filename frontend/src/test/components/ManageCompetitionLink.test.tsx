import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import ManageCompetitionLink from '../../components/league/ManageCompetitionLink';

const league = vi.hoisted(() => ({
  activeGroupCustomCompetition: true,
  activeGroupAdminIds: [7] as number[],
}));

vi.mock('../../context/leagueData', () => ({
  useSession: () => ({ activeGroupId: '3', userId: '7' }),
  useActiveLeague: () => league,
}));

beforeEach(() => {
  league.activeGroupCustomCompetition = true;
  league.activeGroupAdminIds = [7];
});

const show = () =>
  render(
    <MemoryRouter>
      <ManageCompetitionLink />
    </MemoryRouter>,
  );

it('lleva a quien administra a añadir los partidos', () => {
  show();
  expect(screen.getByRole('link', { name: 'Añadir partidos' })).toHaveAttribute(
    'href',
    '/mis-ligas?gestionar=3&desde=inicio',
  );
});

it('no sale para los demás miembros', () => {
  league.activeGroupAdminIds = [1];
  show();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('no sale en una competición oficial', () => {
  league.activeGroupCustomCompetition = false;
  show();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
