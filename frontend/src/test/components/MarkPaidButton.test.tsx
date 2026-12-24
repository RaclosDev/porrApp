import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MarkPaidButton from '../../components/leaderboard/MarkPaidButton';
import { toggleGroupMemberPayment } from '../../services/api';

vi.mock('../../services/api', () => ({
  toggleGroupMemberPayment: vi.fn().mockResolvedValue({ status: 'PAID' }),
}));

it('quien administra marca el pago desde el ranking sin abrir la fila', async () => {
  const openRow = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div onClick={openRow}>
        <MarkPaidButton groupId={4} userId={7} name="Dani" />
      </div>
    </QueryClientProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Marcar a Dani como pagado' }));

  await waitFor(() => expect(toggleGroupMemberPayment).toHaveBeenCalledWith(4, 7, 'PAID'));
  expect(openRow).not.toHaveBeenCalled();
});

it('un doble toque solo apunta el pago una vez', async () => {
  vi.mocked(toggleGroupMemberPayment).mockClear();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MarkPaidButton groupId={4} userId={7} name="Dani" />
    </QueryClientProvider>,
  );
  const button = screen.getByRole('button', { name: 'Marcar a Dani como pagado' });
  // Los dos toques antes de que se repinte el botón.
  act(() => {
    button.click();
    button.click();
  });

  await waitFor(() => expect(toggleGroupMemberPayment).toHaveBeenCalled());
  expect(toggleGroupMemberPayment).toHaveBeenCalledTimes(1);
});
