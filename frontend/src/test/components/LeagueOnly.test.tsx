import { appState } from '../context/leagueDataMock';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import LeagueOnly from '../../components/league/LeagueOnly';

const context = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(() => context.value as never);
vi.mock('../../components/LeagueLoadState', () => ({
  default: ({ error }: { error?: unknown }) => <p>{error ? 'error de carga' : 'cargando'}</p>,
}));

const setup = (value: Record<string, unknown>) => {
  context.value = value;
  return render(
    <MemoryRouter initialEntries={['/poker/mesa']}>
      <Routes>
        <Route path="/" element={<p>inicio</p>} />
        <Route
          path="/poker/mesa"
          element={<LeagueOnly kind="poker">{(id) => <p>mesa de la liga {id}</p>}</LeagueOnly>}
        />
      </Routes>
    </MemoryRouter>,
  );
};

it('enseña la pantalla solo en su clase de liga', () => {
  setup({ leagueKind: 'poker', activeGroupId: '9' });
  expect(screen.getByText('mesa de la liga 9')).toBeInTheDocument();
});

it('en otra clase de liga lleva al inicio', () => {
  setup({ leagueKind: 'matchday', activeGroupId: '9' });
  expect(screen.getByText('inicio')).toBeInTheDocument();
});

it('mientras se abre la liga carga, y si falla lo dice', () => {
  const { unmount } = setup({ leagueKind: 'loading', activeGroupId: '9' });
  expect(screen.getByText('cargando')).toBeInTheDocument();
  unmount();
  setup({ leagueKind: 'error', activeGroupId: '9', groupError: new Error('sin red') });
  expect(screen.getByText('error de carga')).toBeInTheDocument();
});
