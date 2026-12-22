import { act, render, screen, waitFor } from '@testing-library/react';
import { onlineManager, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import OfflineNotice from '../../components/layout/OfflineNotice';
import { ApiError } from '../../services/apiError';
import { queryClient } from '../../services/queryClient';

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  vi.restoreAllMocks();
});

function Screen({ load }: { load: () => Promise<string[]> }) {
  const { data, isLoading, isError } = useQuery({ queryKey: ['prueba'], queryFn: load });
  if (isLoading) return <p>Cargando</p>;
  if (isError) return <p>Error</p>;
  return <p>{data?.length ? data.join() : 'No hay partidos'}</p>;
}

const show = (load: () => Promise<string[]>) =>
  render(
    <QueryClientProvider client={queryClient}>
      <OfflineNotice />
      <Screen load={load} />
    </QueryClientProvider>,
  );

it('sin red no dice que no hay datos: avisa, espera y los pide al volver', async () => {
  onlineManager.setOnline(false);
  const load = vi.fn().mockResolvedValue(['Betis - Sevilla']);
  show(load);

  expect(screen.getByRole('status')).toHaveTextContent('Sin conexión');
  await act(async () => {});
  expect(screen.getByText('Cargando')).toBeInTheDocument();
  expect(load).not.toHaveBeenCalled();

  act(() => onlineManager.setOnline(true));

  expect(await screen.findByText('Betis - Sevilla')).toBeInTheDocument();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

it('abierta ya sin red, el primer fallo basta para saberlo', async () => {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const load = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(0, 'sin red'))
    .mockResolvedValue(['Betis - Sevilla']);
  show(load);

  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sin conexión'));
  expect(screen.getByText('Cargando')).toBeInTheDocument();

  onLine.mockReturnValue(true);
  act(() => onlineManager.setOnline(true));
  expect(await screen.findByText('Betis - Sevilla')).toBeInTheDocument();
});

it('con red, un fallo del servidor sigue siendo un error', async () => {
  show(vi.fn().mockRejectedValue(new ApiError(403, 'no')));
  expect(await screen.findByText('Error')).toBeInTheDocument();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
