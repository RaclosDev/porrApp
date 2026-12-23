import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import EvolutionChart from '../../components/EvolutionChart';
import type { LeaderboardRow } from '../../hooks/useLeaderboard';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

const show = (total: number) => {
  const row = { key: 1, id: 1, name: 'Ana', points: { r1: total, total } };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EvolutionChart
        validResults={[row as unknown as LeaderboardRow]}
        userName="Ana"
        allGames={[]}
        leagueKind="groupStage"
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
