import { act, fireEvent, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { expect, it } from 'vitest';
import AppToaster from '../../components/layout/AppToaster';

it('un aviso que se está yendo, ya invisible, no se queda con los toques', () => {
  render(<AppToaster />);
  act(() => void toast.success('Guardado', { id: 'uno' }));
  const card = () => screen.getByText('Guardado').closest('.app-toast')?.parentElement;
  expect(card()).not.toHaveStyle({ pointerEvents: 'none' });
  act(() => toast.dismiss('uno'));
  expect(card()).toHaveStyle({ pointerEvents: 'none' });
});

it('tocarlo con el dedo lo cierra, salvo en su botón', () => {
  render(<AppToaster />);
  act(() => {
    toast.success(() => <button type="button">Deshacer</button>, { id: 'dos' });
    toast.error('Sin conexión', { id: 'tres' });
  });
  const card = (text: string) => screen.getByText(text).closest('.app-toast')?.parentElement;
  fireEvent.touchEnd(screen.getByText('Deshacer'));
  expect(card('Deshacer')).not.toHaveStyle({ pointerEvents: 'none' });
  fireEvent.touchEnd(screen.getByText('Sin conexión'));
  expect(card('Sin conexión')).toHaveStyle({ pointerEvents: 'none' });
});
