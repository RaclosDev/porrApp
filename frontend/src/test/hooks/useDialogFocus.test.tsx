import { useRef, useState } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { useDialogFocus } from '../../hooks/useDialogFocus';

function Dialog({ onEscape }: { onEscape: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, { onEscape });
  return (
    <div role="dialog" aria-label="Prueba" ref={ref} tabIndex={-1}>
      <button type="button">Primero</button>
      <button type="button">Último</button>
    </div>
  );
}

function Harness({ onEscape = () => {} }: { onEscape?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        Fuera
      </button>
      {open && (
        <Dialog
          onEscape={() => {
            onEscape();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

// jsdom no calcula layout: offsetParent siempre es null.
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get() {
      return this.parentNode;
    },
  });
});
afterAll(() => {
  if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
});

describe('useDialogFocus', () => {
  it('focuses the dialog, closes on Escape and returns focus to the opener', () => {
    const onEscape = vi.fn();
    render(<Harness onEscape={onEscape} />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    opener.focus();
    fireEvent.click(opener);

    expect(screen.getByRole('dialog')).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('keeps Tab inside the dialog', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    const first = screen.getByRole('button', { name: 'Primero' });
    const last = screen.getByRole('button', { name: 'Último' });

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();

    screen.getByRole('button', { name: 'Fuera' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();
  });
});

/** Espera a que el historial se mueva y a que el módulo termine de atenderlo. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
const entryId = () =>
  (window.history.state as { porrappDialog?: string } | null)?.porrappDialog ?? null;

describe('useDialogFocus y el botón «Atrás»', () => {
  it('«Atrás» cierra el diálogo sin salir de la pantalla', async () => {
    const onEscape = vi.fn();
    render(<Harness onEscape={onEscape} />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(entryId()).toBeTruthy();

    window.history.back();
    await settle();
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(entryId()).toBeNull();
  });

  it('al cerrarlo desde la pantalla quita su entrada del historial', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(entryId()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fuera' }));
    await settle();
    expect(entryId()).toBeNull();
  });

  it('si no se puede cerrar (está guardando), sigue atendiendo «Atrás»', async () => {
    const onEscape = vi.fn();
    render(<Dialog onEscape={onEscape} />);
    window.history.back();
    await settle();
    await act(() => new Promise((resolve) => setTimeout(resolve, 120)));
    expect(entryId()).toBeTruthy();
    window.history.back();
    await settle();
    expect(onEscape).toHaveBeenCalledTimes(2);
  });

  it('al pasar de un diálogo a otro reutiliza la entrada', async () => {
    const { rerender } = render(<Dialog key="a" onEscape={() => {}} />);
    const length = window.history.length;
    rerender(<Dialog key="b" onEscape={() => {}} />);
    await settle();
    expect(entryId()).toBeTruthy();
    expect(window.history.length).toBe(length);
  });
});
