import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import LeagueUnavailable from '../../components/LeagueUnavailable';

const show = (props: Parameters<typeof LeagueUnavailable>[0]) =>
  render(
    <MemoryRouter>
      <LeagueUnavailable {...props} />
    </MemoryRouter>,
  );

it('says what happened, retries and offers the way back to the leagues', async () => {
  let finish = () => {};
  const onRetry = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  show({ error: new Error('Liga no encontrada'), onRetry });

  expect(screen.getByRole('alert')).toHaveTextContent('Liga no encontrada');
  expect(screen.getByRole('link', { name: 'Ver mis ligas' })).toHaveAttribute('href', '/mis-ligas');

  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  // Mientras vuelve a pedirlo no se puede pulsar otra vez.
  expect(await screen.findByRole('button', { name: 'Reintentando…' })).toBeDisabled();
  expect(onRetry).toHaveBeenCalledTimes(1);
  finish();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled());
});

it('without anything to retry only leads back to the leagues', () => {
  show({ title: 'Torneo no disponible' });
  expect(screen.getByRole('heading', { name: 'Torneo no disponible' })).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Vuelve a intentarlo o elige otra');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
