import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PokerCloseDialog from '../../components/poker/PokerCloseDialog';

it('propone las cantidades fijas tal cual y deja aparte lo que sobra', async () => {
  const onConfirm = vi.fn();
  render(
    <PokerCloseDialog
      title="¿Cerrar el torneo?"
      message=""
      confirmLabel="Cerrar y guardar"
      standings={['Ana', 'Luis', 'Eva'].map((name, index) => ({
        place: index + 1,
        playerId: index + 1,
        name,
        tied: [index + 1],
      }))}
      pot={5000}
      initial={{ mode: 'amount', values: [2250, 1000, 525] }}
      step={100}
      pactPoints="EQUAL"
      counted
      busy={false}
      onCancel={vi.fn()}
      onConfirm={onConfirm}
    />,
  );
  expect(screen.getByLabelText('Dinero para 1.º Ana')).toHaveValue('22,5');
  expect(screen.getByLabelText('Dinero para 3.º Eva')).toHaveValue('5,25');
  expect(screen.getByRole('status')).toHaveTextContent('12,25');
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar y guardar' }));
  await vi.waitFor(() => expect(onConfirm).toHaveBeenCalled());
  const payouts = onConfirm.mock.calls[0][1] as { prizeCents: number }[];
  expect(payouts.map((row) => row.prizeCents)).toEqual([2250, 1000, 525]);
});
