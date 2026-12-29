import type { ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import EvolutionChart from '../../components/EvolutionChart';
import type { LeaderboardRow } from '../../hooks/useLeaderboard';
import type { Match } from '../../types/api';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

const show = (total: number, props: Partial<ComponentProps<typeof EvolutionChart>> = {}) => {
  const row = { key: 1, id: 1, name: 'Ana', points: { r1: total, total } };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EvolutionChart
        validResults={[row as unknown as LeaderboardRow]}
        userName="Ana"
        allGames={[]}
        leagueKind="groupStage"
        {...props}
      />
    </QueryClientProvider>,
  );
};

it('sin nada jugado hay una línea y ningún control', () => {
  show(0);
  expect(screen.getByText('Aún no hay rondas jugadas.')).toBeInTheDocument();
  expect(screen.queryAllByRole('button')).toEqual([]);
});

it('con puntos sale la gráfica', () => {
  show(3);
  expect(screen.queryByText('Aún no hay rondas jugadas.')).toBeNull();
  expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
});

it('«Solo eliminatorias»: en el primer partido, y sin puntos, se puede volver de «Partido a partido»', () => {
  const game = { round: 'r32', home: 'México', away: 'Suiza', home_score: 1, away_score: 0 };
  show(0, { knockoutsOnly: true, allGames: [game as Match] });
  fireEvent.click(screen.getByRole('button', { name: 'Partido a partido' }));
  expect(screen.queryByText('Aún no hay rondas jugadas.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Por rondas' }));
  expect(screen.getByRole('button', { name: 'Por rondas' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
