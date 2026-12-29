import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PokerResultEditor from '../../components/poker/PokerResultEditor';
import { defaultSettings } from '../../components/poker/pokerFormat';
import type { PokerSession } from '../../services/endpoints/poker';
import { confirmAction } from '../../utils/confirmAction';

vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));
beforeEach(() => vi.mocked(confirmAction).mockReset());

const session = (finalChips: number | null) =>
  ({
    id: 2,
    revision: 0,
    date: '2026-11-25',
    settings: { ...defaultSettings, buyInCents: 1000 },
    eliminations: [2],
    results: [
      {
        playerId: 1,
        name: 'Kike',
        place: 1,
        paidCents: 1000,
        prizeCents: 2000,
        rebuys: 0,
        addOns: 0,
        finalChips,
        points: 5,
      },
      {
        playerId: 2,
        name: 'Toto',
        place: 2,
        paidCents: 1000,
        prizeCents: 0,
        rebuys: 0,
        addOns: 0,
        finalChips: finalChips === null ? null : 0,
        points: 0,
      },
    ],
  }) as unknown as PokerSession;

describe('PokerResultEditor', () => {
  it('con algo corregido sin guardar, pregunta antes de cerrar; sin tocar nada, no', async () => {
    const onClose = vi.fn();
    const editor = (
      <PokerResultEditor session={session(null)} busy={false} onSave={vi.fn()} onClose={onClose} />
    );
    const first = render(editor);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(confirmAction).not.toHaveBeenCalled();
    first.unmount();

    render(editor);
    fireEvent.click(screen.getByRole('button', { name: 'Bajar a Kike' }));
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    await vi.waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);

    vi.mocked(confirmAction).mockResolvedValueOnce(true);
    await vi.waitFor(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
      expect(onClose).toHaveBeenCalledTimes(2);
    });
  });

  it('«Cancelar» también pregunta si hay algo corregido', async () => {
    const onClose = vi.fn();
    render(
      <PokerResultEditor session={session(null)} busy={false} onSave={vi.fn()} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Bajar a Kike' }));
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await vi.waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('quita las fichas si no se contaron', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(
      <PokerResultEditor session={session(20000)} busy={false} onSave={onSave} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByLabelText(/las fichas no se contaron/i));
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await vi.waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ clearChips: true }),
        expect.anything(),
      ),
    );
  });

  it('deja guardar unas recompras apuntadas a mano por encima del límite', () => {
    const over = session(null);
    over.settings.rebuy = { costCents: 500, chips: 1000, limit: 2, throughLevel: 1 };
    over.results[0].rebuys = 3;
    render(<PokerResultEditor session={over} busy={false} onSave={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByLabelText<HTMLInputElement>('Recompras de Kike').max).toBe('3');
    expect(screen.getByLabelText<HTMLInputElement>('Recompras de Toto').max).toBe('2');
  });

  // Ana y Gus pactan empatados; Bea, Dani y Eva habían caído antes.
  const names = ['Ana', 'Gus', 'Bea', 'Dani', 'Eva'];
  const deal = {
    ...session(null),
    eliminations: [5, 4, 3],
    results: names.map((name, index) => ({
      playerId: index + 1,
      name,
      place: index < 2 ? 1 : index + 1,
      paidCents: 1000,
      prizeCents: [2250, 2250, 500, 0, 0][index],
      rebuys: 0,
      addOns: 0,
      finalChips: index < 2 ? 25000 : 0,
      points: 0,
    })),
  } as unknown as PokerSession;
  const open = () => {
    const onSave = vi.fn().mockResolvedValue(false);
    render(<PokerResultEditor session={deal} busy={false} onSave={onSave} onClose={vi.fn()} />);
    return onSave;
  };
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const list = () =>
    screen.getAllByRole('listitem').map((row) => row.textContent!.match(/^(\d+\.º)/)![1]);
  const sent = (onSave: ReturnType<typeof open>) =>
    onSave.mock.calls[0][0].standings.map(
      (row: { playerId: number; place: number; prizeCents: number }) => [
        row.playerId,
        row.place,
        row.prizeCents,
      ],
    );

  it('mover a uno conserva el empate de los demás y no pregunta si cuadra con las fichas', async () => {
    const onSave = open();
    expect(list()).toEqual(['1.º', '1.º', '3.º', '4.º', '5.º']);
    press('Subir a Eva');
    press('Guardar cambios');
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(confirmAction).not.toHaveBeenCalled();
    expect(sent(onSave)).toEqual([
      [1, 1, 2250],
      [2, 1, 2250],
      [3, 3, 500],
      [5, 4, 0],
      [4, 5, 0],
    ]);
  });

  it('subir por delante de un empate lo salta entero, parte sus premios y avisa de las fichas', async () => {
    const onSave = open();
    press('Subir a Bea');
    expect(list()).toEqual(['1.º', '2.º', '2.º', '4.º', '5.º']);
    vi.mocked(confirmAction).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    press('Guardar cambios');
    await vi.waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
    expect(vi.mocked(confirmAction).mock.calls[0][0].message).toBe(
      'Bea (0 fichas) queda por delante de Ana (25.000).',
    );
    await Promise.resolve();
    expect(onSave).not.toHaveBeenCalled();
    press('Guardar cambios');
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(sent(onSave).slice(0, 3)).toEqual([
      [3, 1, 2250],
      [1, 2, 1375],
      [2, 2, 1375],
    ]);
  });

  it('quien empata puede salir de su empate', () => {
    open();
    press('Bajar a Ana');
    expect(list()).toEqual(['1.º', '2.º', '3.º', '4.º', '5.º']);
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Gus');
  });

  it('pregunta antes de guardar más premios que el bote', async () => {
    const onSave = open();
    fireEvent.change(screen.getByLabelText('Premio de Dani'), { target: { value: '10' } });
    vi.mocked(confirmAction).mockResolvedValueOnce(true);
    press('Guardar cambios');
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '¿Repartir más que el bote?',
        confirmLabel: 'Repartir de todos modos',
      }),
    );
  });

  it('al quitar las fichas respeta los puestos si un eliminado ya se corrigió por delante', async () => {
    const [ana, gus, bea, ...rest] = deal.results;
    const corrected = {
      ...deal,
      results: [{ ...bea, place: 1 }, { ...ana, place: 2 }, { ...gus, place: 2 }, ...rest],
    };
    const onSave = vi.fn().mockResolvedValue(false);
    render(
      <PokerResultEditor session={corrected} busy={false} onSave={onSave} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByLabelText(/las fichas no se contaron/i));
    expect(list()).toEqual(['1.º', '2.º', '2.º', '4.º', '5.º']);
    press('Guardar cambios');
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(sent(onSave).map(([id, place]: number[]) => [id, place])).toEqual([
      [3, 1],
      [1, 2],
      [2, 2],
      [4, 4],
      [5, 5],
    ]);
  });

  it('sin fichas no ofrece quitarlas', () => {
    render(
      <PokerResultEditor session={session(null)} busy={false} onSave={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.queryByLabelText(/las fichas no se contaron/i)).toBeNull();
  });
});
