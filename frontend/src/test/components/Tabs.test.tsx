import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Tabs, { type TabItem } from '../../components/Tabs';

const ITEMS: TabItem[] = [
  { id: 'a', label: 'Uno' },
  { id: 'b', label: 'Dos', count: 3 },
  { id: 'c', label: 'Tres', dot: 'Cambios sin guardar' },
];

function Harness({ initial = 'a', onChange }: { initial?: string | null; onChange?: () => void }) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <Tabs
      aria-label="Secciones"
      items={ITEMS}
      value={value}
      onChange={(id) => {
        onChange?.();
        setValue(id);
      }}
    />
  );
}

describe('Tabs', () => {
  it('es una lista de pestañas con nombre y solo la activa seleccionada', () => {
    render(<Harness />);
    expect(screen.getByRole('tablist', { name: 'Secciones' })).toBeInTheDocument();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
  });

  it('elige la pestaña pulsada', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('tab', { name: /Dos/ }));
    expect(screen.getByRole('tab', { name: /Dos/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Uno' })).toHaveAttribute('aria-selected', 'false');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('avisa también al pulsar la pestaña que ya está activa', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Uno' }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('se mueve con las flechas, Inicio y Fin, y lleva el foco con la selección', () => {
    render(<Harness />);
    const tab = (name: RegExp | string) => screen.getByRole('tab', { name });
    tab('Uno').focus();

    fireEvent.keyDown(tab('Uno'), { key: 'ArrowRight' });
    expect(tab(/Dos/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/Dos/)).toHaveFocus();
    expect(tab(/Dos/).tabIndex).toBe(0);
    expect(tab('Uno').tabIndex).toBe(-1);

    fireEvent.keyDown(tab(/Dos/), { key: 'End' });
    expect(tab(/Tres/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/Tres/)).toHaveFocus();

    // Al final de la fila da la vuelta.
    fireEvent.keyDown(tab(/Tres/), { key: 'ArrowRight' });
    expect(tab('Uno')).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(tab('Uno'), { key: 'ArrowLeft' });
    expect(tab(/Tres/)).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(tab(/Tres/), { key: 'Home' });
    expect(tab('Uno')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Uno')).toHaveFocus();
  });

  it('ignora el resto de teclas', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Uno' }), { key: 'a' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('con ninguna activa, la primera sigue recibiendo el foco con el tabulador', () => {
    render(<Harness initial={null} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'false',
      'false',
      'false',
    ]);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
  });

  it('muestra el contador y la marca de aviso con su nombre accesible', () => {
    render(<Harness />);
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Cambios sin guardar' })).toBeInTheDocument();
  });

  it('enlaza cada pestaña con su panel por id', () => {
    render(
      <Tabs
        aria-label="Secciones"
        idPrefix="seccion"
        panelId={(id) => `panel-${id}`}
        items={ITEMS}
        value="b"
        onChange={() => {}}
      />,
    );
    const tab = screen.getByRole('tab', { name: /Dos/ });
    expect(tab).toHaveAttribute('id', 'seccion-b');
    expect(tab).toHaveAttribute('aria-controls', 'panel-b');
  });

  it('el tamaño pequeño y el ancho completo son clases del mismo control', () => {
    render(
      <Tabs aria-label="Secciones" size="sm" fill items={ITEMS} value="a" onChange={() => {}} />,
    );
    const list = screen.getByRole('tablist');
    expect(list).toHaveClass('tabs', 'tabs-sm', 'tabs-fill');
  });
});
