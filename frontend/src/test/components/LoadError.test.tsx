import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import LoadError from '../../components/LoadError';

it('announces what failed and retries, blocking the button until the retry settles', async () => {
  let finish = () => {};
  const onRetry = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  render(<LoadError message="No se pudo cargar la clasificación." onRetry={onRetry} />);

  expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar la clasificación.');
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByRole('button', { name: 'Reintentando…' })).toBeDisabled();
  expect(onRetry).toHaveBeenCalledTimes(1);
  finish();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled());
});

it('recovers the button when the retry fails again', async () => {
  const onRetry = vi.fn(() => Promise.reject(new Error('sin red')));
  render(<LoadError message="No se pudieron cargar los partidos." onRetry={onRetry} />);

  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled());
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it('follows the caller when it already knows the retry is running', () => {
  const onRetry = vi.fn();
  const { rerender } = render(<LoadError message="Sin datos." onRetry={onRetry} retrying />);
  expect(screen.getByRole('button', { name: 'Reintentando…' })).toBeDisabled();

  rerender(<LoadError message="Sin datos." onRetry={onRetry} retrying={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it('without anything to retry shows only the message, with the extra class', () => {
  render(<LoadError message="No se pudo cargar el cuadro." className="mb-5" />);
  expect(screen.getByRole('alert')).toHaveClass('load-error', 'mb-5');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
