import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider, Routes, Route, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { appState, type AppState } from '../context/leagueDataMock';
import SeasonPredictor from '../../pages/SeasonPredictor';
import { carriedRound, keepRound, keptRound } from '../../utils/keptRound';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', () => ({ fetchMyPredictions: vi.fn(async () => []) }));
vi.mock('../../hooks/useCustomLock', () => ({ useCustomLock: () => ({ state: {} }) }));
vi.mock('../../hooks/useLeaguePredictions', () => ({ useMyLeaguePrediction: () => null }));
vi.mock('../../pages/KnockoutDrawPredictor', () => ({ default: () => <p>Cruces</p> }));
vi.mock('../../pages/MatchdayPredictor', () => ({
  LeagueMatchdays: () => {
    const { state } = useLocation();
    return <p>Se abre en {keptRound('10') ?? carriedRound(state, '10') ?? 'la actual'}</p>;
  },
}));

appState.mockImplementation(
  () =>
    ({
      activeGroupId: '10',
      activeGroupSeasonPhases: ['MATCHDAYS', 'KNOCKOUTS'],
      isAuthenticated: true,
    }) as unknown as AppState,
);

/** Como en la app: las rutas reciben la dirección a mano. */
const App = () => (
  <Routes location={useLocation()}>
    <Route path="*" element={<SeasonPredictor />} />
  </Routes>
);

let router: ReturnType<typeof createBrowserRouter>;
/** La pantalla recién cargada en Eliminatorias, con la jornada que se eligió antes de recargar. */
const reload = async () => {
  window.history.replaceState(null, '', '/prediction?fase=eliminatorias');
  keepRound('10', 'Jornada 8');
  router = createBrowserRouter([{ path: '*', element: <App /> }]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText('Cruces');
};
afterEach(() => router.dispose());

it('la jornada elegida sigue al volver a «Jornadas» tras recargar en otra fase', async () => {
  await reload();
  fireEvent.click(screen.getByRole('tab', { name: 'Jornadas' }));
  expect(await screen.findByText('Se abre en Jornada 8')).toBeInTheDocument();
});

it('al entrar de nuevo desde el menú sale la actual', async () => {
  await reload();
  await act(() => router.navigate('/prediction?fase=eliminatorias'));
  expect(keptRound('10')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Jornadas' }));
  expect(await screen.findByText('Se abre en la actual')).toBeInTheDocument();
});
