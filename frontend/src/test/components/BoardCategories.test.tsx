import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MatchSheet from '../../components/board/MatchSheet';
import type { SheetActions } from '../../components/board/sheet/sheetTypes';
import type { BoardMatch, BoardRules } from '../../services/endpoints/board';
import { confirmAction } from '../../utils/confirmAction';
import { finished, keptInMemory, match, names } from '../boardFixtures';

vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn(async () => false) }));

const rules: BoardRules = {
  mode: 'CATEGORIES',
  fields: [
    { key: 'militar', label: 'Militar', scope: 'ROUND', type: 'NUMBER' },
    { key: 'ciencia', label: 'Ciencia', scope: 'ROUND', type: 'NUMBER' },
  ],
};
const open = match('FINAL', rules, { entries: [] });
let kept = keptInMemory();
const add = vi.fn<SheetActions['add']>();
const edit = vi.fn<SheetActions['edit']>();
const sheet = (current: BoardMatch, busy = false) => (
  <MatchSheet match={current} names={names} actions={{ busy, add, edit, kept } as never} />
);
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  kept = keptInMemory();
  add.mockReset().mockResolvedValue(true);
  edit.mockReset().mockResolvedValue(true);
  vi.mocked(confirmAction).mockReset().mockResolvedValue(false);
});

describe('puntos por apartados', () => {
  it('si otro cierra la partida mientras se escribe, avisa y al reabrir sigue lo escrito', async () => {
    const theirs = match('FINAL', rules);
    const { rerender } = render(sheet(open));
    type('Militar de Ana', '7');
    rerender(sheet({ ...finished(theirs), canEdit: false }));
    expect(screen.getByText(/Otro ya ha guardado el resultado/)).toBeInTheDocument();
    expect(screen.getByLabelText('Militar de Ana')).toHaveValue('7');
    expect(screen.queryByRole('button', { name: /^Guardar/ })).not.toBeInTheDocument();

    rerender(sheet(theirs));
    expect(screen.queryByText(/Otro ya ha guardado/)).not.toBeInTheDocument();
    expect(screen.getByText(/Hay otro resultado guardado/)).toBeInTheDocument();
    expect(screen.getByLabelText('Militar de Ana')).toHaveValue('7');
    vi.mocked(confirmAction).mockResolvedValue(true);
    press('Guardar corrección');
    await waitFor(() => expect(edit).toHaveBeenCalledWith(901, expect.anything()));
  });

  it('si se pierde la respuesta de lo que uno mismo guardó, no dice que lo guardó otro', async () => {
    add.mockResolvedValue(false);
    vi.mocked(confirmAction).mockResolvedValue(true);
    const { rerender } = render(sheet(open));
    type('Militar de Ana', '7');
    press('Guardar resultado');
    await waitFor(() => expect(add).toHaveBeenCalled());
    const mine = match('FINAL', rules);
    const entry = mine.entries[0]!;
    const values = entry.values.map((value) => ({
      ...value,
      extras: value.sideId === mine.sides[0]!.id ? { militar: 7 } : null,
    }));
    rerender(sheet(finished({ ...mine, entries: [{ ...entry, values }] })));
    expect(screen.queryByText(/Otro ya ha guardado/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Militar de Ana')).not.toBeInTheDocument();
  });

  it('lo escrito se puede borrar; sin nada escrito, al cerrarla otro no queda nada', () => {
    const closed = { ...finished(match('FINAL', rules)), canEdit: false };
    const { rerender, unmount } = render(sheet(open));
    type('Militar de Ana', '7');
    rerender(sheet(closed));
    press('Borrar lo escrito');
    expect(screen.queryByLabelText('Militar de Ana')).not.toBeInTheDocument();
    unmount();
    kept = keptInMemory();

    const again = render(sheet(open));
    again.rerender(sheet(closed));
    expect(screen.queryByLabelText('Militar de Ana')).not.toBeInTheDocument();
  });

  it('un apartado fuera de rango dice de quién es', () => {
    render(sheet(open));
    type('Militar de Ana', '7');
    type('Ciencia de Bea', '1200');
    expect(screen.getByRole('alert')).toHaveTextContent('Ciencia de Bea: entre -1000 y 1000');
    expect(screen.getByRole('button', { name: 'Guardar resultado' })).toBeDisabled();
  });

  it('con gente en blanco pregunta antes de cerrar la partida', async () => {
    render(sheet(open));
    type('Militar de Ana', '7');
    press('Guardar resultado');
    await waitFor(() =>
      expect(confirmAction).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Faltan puntos',
          message: 'Contarán como 0: Bea, Carlos',
        }),
      ),
    );
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Militar de Ana')).toHaveValue('7');

    type('Ciencia de Bea', '1');
    type('Ciencia de Carlos', '0');
    vi.mocked(confirmAction).mockClear();
    press('Guardar resultado');
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(confirmAction).not.toHaveBeenCalled();
  });
});
