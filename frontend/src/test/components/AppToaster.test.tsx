import { act, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { expect, it } from 'vitest';
import AppToaster from '../../components/layout/AppToaster';

it('un aviso que se está yendo, ya invisible, no se queda con los toques', () => {
  render(<AppToaster />);
  act(() => void toast.success('Guardado', { id: 'uno' }));
  const card = () => screen.getByText('Guardado').closest('.app-toast');
  expect(card()).not.toHaveStyle({ pointerEvents: 'none' });
  act(() => toast.dismiss('uno'));
  expect(card()).toHaveStyle({ pointerEvents: 'none' });
});
