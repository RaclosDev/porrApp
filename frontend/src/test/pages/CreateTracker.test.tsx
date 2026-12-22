import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import CreateTracker from '../../pages/CreateTracker';
import { createBoardLeague } from '../../services/endpoints/board';

vi.mock('../../services/endpoints/board', async (original) => ({
  ...(await original<typeof import('../../services/endpoints/board')>()),
  createBoardLeague: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/marcador/nuevo']}>
        <Routes>
          <Route path="/marcador/nuevo" element={<CreateTracker />} />
          <Route path="/" element={<p>Marcador abierto</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

it('crea un grupo sin elegir juego, puntuación ni asistentes', async () => {
  vi.mocked(createBoardLeague).mockResolvedValue({ id: 9 } as never);
  renderPage();

  expect(screen.queryByLabelText(/jugador/i)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Nombre de la liga'), { target: { value: ' Gym ' } });
  expect(screen.queryByText('¿Cómo se puntúa?')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Catán' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));

  expect(await screen.findByText('Marcador abierto')).toBeInTheDocument();
  expect(createBoardLeague).toHaveBeenCalledWith('Gym', expect.any(String));
});

it('avisa si falta el nombre y enseña el error del servidor', async () => {
  vi.mocked(createBoardLeague).mockRejectedValue(new Error('Sin conexión'));
  renderPage();

  fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Ponle nombre');
  expect(createBoardLeague).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText('Nombre de la liga'), { target: { value: 'Mus' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión'));
});
