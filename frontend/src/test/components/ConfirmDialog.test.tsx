import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ConfirmDialog from '../../components/ConfirmDialog';
import { askChoice, confirmAction } from '../../utils/confirmAction';
import { installDoubleTapGuard } from '../../utils/ignoreDoubleTap';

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
    installDoubleTapGuard();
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
    // jsdom no coloca nada: cerrado el diálogo, lo que hay bajo el dedo es el botón de detrás.
    document.elementFromPoint = () => under;

    for (const [label, confirmed, x] of [
      ['Eliminar liga', true, 50],
      ['Cancelar', false, 150],
    ] as const) {
      const answer = ask();
      tap(screen.getByRole('button', { name: label }), x);
      await expect(answer).resolves.toBe(confirmed);
      tap(under, x + 5);
      expect(behind).not.toHaveBeenCalled();
    }

    const answer = ask();
    tap(screen.getByRole('button', { name: 'Eliminar liga' }), 250);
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

  it('con dos respuestas, cerrarla o que la tape otra pregunta no cuenta como ninguna', async () => {
    render(<ConfirmDialog />);
    const choose = () => {
      let answer!: Promise<boolean | null>;
      act(() => {
        answer = askChoice({
          title: '¿Cuál?',
          message: 'Hay dos.',
          confirmLabel: 'Una',
          cancelLabel: 'Otra',
        });
      });
      return answer;
    };

    const other = choose();
    fireEvent.click(screen.getByRole('button', { name: 'Otra' }));
    await expect(other).resolves.toBe(false);

    const escaped = choose();
    fireEvent.keyDown(document, { key: 'Escape' });
    await expect(escaped).resolves.toBeNull();

    const outside = choose();
    fireEvent.click(screen.getByRole('alertdialog').parentElement!);
    await expect(outside).resolves.toBeNull();

    const covered = choose();
    void ask();
    await expect(covered).resolves.toBeNull();
  });
});
