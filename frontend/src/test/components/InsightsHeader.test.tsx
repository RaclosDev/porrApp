import { appState, type AppState } from '../context/leagueDataMock';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import InsightsHeader from '../../components/insights/InsightsHeader';
import type { LeagueKind } from '../../context/leagueKind';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../components/layout/prefetchRoute', () => ({ prefetchRoute: vi.fn() }));

const header = (leagueKind: LeagueKind) => {
  appState.mockReturnValue({ leagueKind } as AppState);
  return render(
    <MemoryRouter initialEntries={['/search']}>
      <InsightsHeader leagueName="Mi liga" summary="Por jugador" />
    </MemoryRouter>,
  );
};

const tabs = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

it('en el tenis cambia entre las estadísticas por partido y el buscador', () => {
  header('tennisDraw');

  expect(screen.getByText('Mi liga')).toBeInTheDocument();
  expect(tabs()).toEqual(['Por partido', 'Buscador']);
  expect(screen.getByRole('tab', { name: 'Por partido' })).toHaveAttribute(
    'aria-selected',
    'false',
  );
  expect(screen.getByRole('tab', { name: 'Buscador' })).toHaveAttribute('aria-selected', 'true');
});

it('en las ligas de cuadro y en la Fórmula 1 la pestaña es Más elegidos', () => {
  header('knockoutDraw');

  expect(tabs()).toEqual(['Más elegidos', 'Buscador']);
});

it('sin buscador no hay pestañas', () => {
  header('matchday');

  expect(screen.queryByRole('tablist')).toBeNull();
});
