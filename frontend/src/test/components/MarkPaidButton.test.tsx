import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MarkPaidButton from '../../components/leaderboard/MarkPaidButton';
import { toggleGroupMemberPayment } from '../../services/api';
import { queryKeys } from '../../services/queryKeys';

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

it('el pago se ve al tocar, sin esperar al servidor, y vuelve atrás si lo rechaza', async () => {
  let refuse = () => {};
  vi.mocked(toggleGroupMemberPayment).mockImplementationOnce(
    () => new Promise((_resolve, reject) => (refuse = () => reject(new Error('no')))),
  );
  const client = new QueryClient();
  const key = queryKeys.leaderboard(4);
  client.setQueryData(key, [{ userId: 7, paid: false }]);
  render(
    <QueryClientProvider client={client}>
      <MarkPaidButton groupId={4} userId={7} name="Dani" />
    </QueryClientProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Marcar a Dani como pagado' }));
  await waitFor(() => expect(client.getQueryData(key)).toEqual([{ userId: 7, paid: true }]));
  refuse();
  await waitFor(() => expect(client.getQueryData(key)).toEqual([{ userId: 7, paid: false }]));
});
