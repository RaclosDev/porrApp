import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MatchSheet from '../../components/board/MatchSheet';
import type { SheetActions } from '../../components/board/sheet/sheetTypes';
import type { BoardMatch, BoardRules, BoardSheet } from '../../services/endpoints/board';
import { confirmAction } from '../../utils/confirmAction';
import { match, names } from '../boardFixtures';

vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn(async () => false) }));

const add = vi.fn<SheetActions['add']>();
const sheet = (current: BoardMatch) => (
  <MatchSheet match={current} names={names} actions={{ busy: false, add } as never} />
);
const withRounds = (kind: BoardSheet, rules: BoardRules, rounds: number) => {
  const base = match(kind, rules);
  const entries = Array.from({ length: rounds }, (_, index) => ({
    ...base.entries[0],
    id: 901 + index,
    number: index + 1,
  }));
  return { ...base, entries, version: rounds };
};
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  add.mockReset().mockResolvedValue(true);
  vi.mocked(confirmAction).mockReset().mockResolvedValue(false);
});

describe('dos móviles apuntan la misma ronda', () => {
  it('por puntos: con algo escrito avisa, pregunta antes de apuntar y no lo pierde', async () => {
    const { rerender } = render(sheet(withRounds('ROUND_POINTS', {}, 0)));
    type('Puntos de Ana', '7');
    rerender(sheet(withRounds('ROUND_POINTS', {}, 1)));
    expect(screen.getByText('La ronda 1 ya está apuntada.')).toBeInTheDocument();
    press('Apuntar');
    await waitFor(() =>
      expect(confirmAction).toHaveBeenCalledWith(
        expect.objectContaining({ confirmLabel: 'Apuntar ronda 2' }),
      ),
    );
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Puntos de Ana')).toHaveValue('7');

    vi.mocked(confirmAction).mockResolvedValue(true);
    press('Apuntar');
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.anything(), 1, expect.any(String)));
    await waitFor(() => expect(screen.getByLabelText('Puntos de Ana')).toHaveValue(''));
  });

  it('lo escrito se puede borrar, y lo siguiente se apunta sin preguntar', async () => {
    const { rerender } = render(sheet(withRounds('ROUND_POINTS', {}, 0)));
    type('Puntos de Ana', '7');
    rerender(sheet(withRounds('ROUND_POINTS', {}, 1)));
    press('Borrar lo escrito');
    expect(screen.getByLabelText('Puntos de Ana')).toHaveValue('');
    type('Puntos de Ana', '3');
    press('Apuntar');
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(confirmAction).not.toHaveBeenCalled();
  });

  it('sin nada escrito, la ronda del otro no cambia nada', async () => {
    const { rerender } = render(sheet(withRounds('ROUND_POINTS', {}, 0)));
    rerender(sheet(withRounds('ROUND_POINTS', {}, 1)));
    expect(screen.queryByText(/ya está apuntada/)).not.toBeInTheDocument();
    type('Puntos de Ana', '3');
    press('Apuntar');
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(confirmAction).not.toHaveBeenCalled();
  });

  it('bazas pedidas: también pregunta', async () => {
    const rules: BoardRules = {
      mode: 'BIDS',
      fields: ['bid', 'made'].map((key) => ({ key, label: key, scope: 'ROUND', type: 'NUMBER' })),
    };
    const { rerender } = render(sheet(withRounds('ROUND_POINTS', rules, 0)));
    for (const name of ['Ana', 'Bea', 'Carlos']) {
      type(`Bazas que pide ${name}`, '1');
      type(`Bazas que hace ${name}`, '1');
    }
    rerender(sheet(withRounds('ROUND_POINTS', rules, 1)));
    press('Apuntar ronda');
    await waitFor(() => expect(confirmAction).toHaveBeenCalled());
    expect(add).not.toHaveBeenCalled();
  });

  it('«Gana el juego»: pregunta si la mano del otro acaba de llegar, no entre las propias', async () => {
    const { rerender } = render(sheet(withRounds('SETS', {}, 0)));
    const ana = () =>
      fireEvent.click(screen.getAllByRole('button', { name: 'Gana el juego' })[0] as HTMLElement);
    ana();
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    rerender(sheet(withRounds('SETS', {}, 1)));
    ana();
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    rerender(sheet(withRounds('SETS', {}, 2)));
    expect(confirmAction).not.toHaveBeenCalled();

    rerender(sheet(withRounds('SETS', {}, 3)));
    ana();
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('de un toque: pregunta si la del otro acaba de llegar, no entre rondas propias', async () => {
    const { rerender } = render(sheet(withRounds('ROUND_WINS', {}, 0)));
    const ana = () => document.querySelector('.board-winner-btn') as HTMLElement;
    fireEvent.click(ana());
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    rerender(sheet(withRounds('ROUND_WINS', {}, 1)));
    fireEvent.click(ana());
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    rerender(sheet(withRounds('ROUND_WINS', {}, 2)));
    expect(confirmAction).not.toHaveBeenCalled();

    rerender(sheet(withRounds('ROUND_WINS', {}, 3)));
    fireEvent.click(ana());
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
    expect(add).toHaveBeenCalledTimes(2);
  });
});
