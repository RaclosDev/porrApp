import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ConfirmDialog from '../../components/ConfirmDialog';
import { confirmAction } from '../../utils/confirmAction';

function ask() {
  let answer!: Promise<boolean>;
  act(() => {
    answer = confirmAction({
      title: '¿Eliminar «Amigos»?',
      message: 'No se puede deshacer.',
      confirmLabel: 'Eliminar liga',
    });
  });
  return answer;
}

describe('ConfirmDialog', () => {
  it('resuelve true al pulsar la acción y se cierra', async () => {
    render(<ConfirmDialog />);
    const answer = ask();

    const dialog = screen.getByRole('alertdialog', { name: '¿Eliminar «Amigos»?' });
    expect(dialog).toHaveAccessibleDescription('No se puede deshacer.');
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar liga' }));

    await expect(answer).resolves.toBe(true);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('el segundo toque de uno doble no cae en lo de detrás; uno en otro sitio, sí', async () => {
    const behind = vi.fn();
    render(
      <>
        <button type="button" onClick={behind}>
          Detrás
        </button>
        <ConfirmDialog />
      </>,
    );
    const tap = (element: Element, clientX: number) => {
      fireEvent.pointerDown(element, { clientX, clientY: 100 });
      fireEvent.click(element, { clientX, clientY: 100, detail: 1 });
    };
    const under = screen.getByRole('button', { name: 'Detrás' });

    for (const [label, confirmed] of [
      ['Eliminar liga', true],
      ['Cancelar', false],
    ] as const) {
      const answer = ask();
      tap(screen.getByRole('button', { name: label }), 50);
      await expect(answer).resolves.toBe(confirmed);
      tap(under, 55);
      expect(behind).not.toHaveBeenCalled();
      // Solo se come el segundo: el siguiente, aunque sea en el mismo sitio, ya cuenta.
      tap(under, 55);
      expect(behind).toHaveBeenCalledTimes(1);
      behind.mockClear();
    }

    const answer = ask();
    tap(screen.getByRole('button', { name: 'Eliminar liga' }), 50);
    await answer;
    tap(under, 300);
    expect(behind).toHaveBeenCalledTimes(1);
  });

  it('resuelve false con Cancelar, con Escape y al pulsar fuera', async () => {
    render(<ConfirmDialog />);

    const cancelled = ask();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await expect(cancelled).resolves.toBe(false);

    const escaped = ask();
    fireEvent.keyDown(document, { key: 'Escape' });
    await expect(escaped).resolves.toBe(false);

    const outside = ask();
    fireEvent.click(screen.getByRole('alertdialog').parentElement!);
    await expect(outside).resolves.toBe(false);
  });
});
