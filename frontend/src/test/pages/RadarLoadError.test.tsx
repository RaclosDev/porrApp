import { appState } from '../context/leagueDataMock';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import Radar from '../../pages/Radar';
import { appStateWith } from '../context/fixtures';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

const open = (fields: Parameters<typeof appStateWith>[0]) => {
  appState.mockReturnValue(appStateWith(fields));
  render(
    <MemoryRouter>
      <Radar />
    </MemoryRouter>,
  );
};

afterEach(() => vi.clearAllMocks());

it('si los partidos no se pueden pedir, lo dice y deja reintentar en vez de decir que no hay', () => {
  const retryMatchRadar = vi.fn();
  open({ matchRadarError: true, retryMatchRadar });

  expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron cargar los partidos.');
  expect(screen.queryByText(/No hay próximos partidos/)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(retryMatchRadar).toHaveBeenCalledTimes(1);
});

it('mientras el radar se está pidiendo no dice que no hay partidos', () => {
  open({ loadingMatchRadar: true });

  expect(screen.queryByText(/No hay próximos partidos/)).not.toBeInTheDocument();
});

it('con respuesta y sin partidos sí dice que no hay', () => {
  open({});

  expect(screen.getByText(/No hay próximos partidos/)).toBeInTheDocument();
});
