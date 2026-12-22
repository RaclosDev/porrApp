import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ErrorBoundary from '../../components/ErrorBoundary';

vi.mock('../../services/errorReporting', () => ({ reportClientError: vi.fn() }));

const Broken = (): never => {
  throw new Error('pantalla rota');
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('al cambiar de pantalla se recupera, sin recargar', () => {
  const { rerender } = render(
    <ErrorBoundary screen="/stats">
      <Broken />
    </ErrorBoundary>,
  );
  expect(screen.getByText('Esta pantalla ha fallado')).toBeInTheDocument();

  rerender(
    <ErrorBoundary screen="/ranking">
      <p>Ranking</p>
    </ErrorBoundary>,
  );
  expect(screen.getByText('Ranking')).toBeInTheDocument();
});

it('limpiar los datos locales pide confirmación si hay borradores', () => {
  localStorage.setItem('draft_matchday_u7_g10', '{"1":{"sign":"X"}}');
  render(
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Limpiar datos locales y reiniciar' }));

  expect(localStorage.getItem('draft_matchday_u7_g10')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Se borrarán tus borradores/ }));
  expect(localStorage.getItem('draft_matchday_u7_g10')).toBeNull();
});
