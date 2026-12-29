import { act, render } from '@testing-library/react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { expect, it } from 'vitest';
import { useBackToClose } from '../../hooks/useBackToClose';
import { connectDialogHistory } from '../../services/dialogHistory';
import { keepRound, keptRound, useKeepRound } from '../../utils/keptRound';

const Menu = ({ open }: { open: boolean }) => {
  useBackToClose(() => {}, open);
  return null;
};
/** El menú quita su entrada del historial un momento después de cerrarse. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 150)));

it('la jornada elegida en un menú se queda en la pantalla al cerrarse el menú', async () => {
  const view = render(<Menu open={false} />);
  keepRound('10', 'Jornada 24');
  view.rerender(<Menu open />);
  await settle();
  keepRound('10', 'Jornada 27');
  view.rerender(<Menu open={false} />);
  await settle();
  expect(window.history.state).not.toHaveProperty('porrappDialog');
  expect(keptRound('10')).toBe('Jornada 27');
});

it('también si al cerrarse se abre otro menú en su sitio', async () => {
  const both = (first: boolean, second: boolean) => (
    <>
      <Menu open={first} />
      <Menu open={second} />
    </>
  );
  const view = render(both(true, false));
  await settle();
  keepRound('10', 'Jornada 12');
  view.rerender(both(false, true));
  await settle();
  view.rerender(both(false, false));
  await settle();
  expect(keptRound('10')).toBe('Jornada 12');
});

it('también en la primera pantalla que se abre, cuya entrada aún no tiene clave', async () => {
  window.history.replaceState(null, '');
  const router = createBrowserRouter([{ path: '*', element: null }]);
  connectDialogHistory(router);
  expect(window.history.state).not.toHaveProperty('key');
  const view = render(<Menu open />);
  await settle();
  keepRound('10', 'Jornada 5');
  view.rerender(<Menu open={false} />);
  await settle();
  expect(keptRound('10')).toBe('Jornada 5');
  router.dispose();
});

it('sigue guardada si la pantalla cambia su dirección, y `null` la olvida', async () => {
  window.history.replaceState(null, '');
  let label: string | null | undefined = undefined;
  const Page = () => {
    useKeepRound('10', label);
    return null;
  };
  const router = createBrowserRouter([{ path: '*', element: <Page /> }]);
  const go = (search: string) => act(() => router.navigate({ search }, { replace: true }));
  render(<RouterProvider router={router} />);
  keepRound('10', 'Jornada 12');
  label = 'Jornada 12';
  await go('?fase=jornadas');
  expect(keptRound('10')).toBe('Jornada 12');
  label = null;
  await go('');
  expect(keptRound('10')).toBeNull();
  router.dispose();
});
