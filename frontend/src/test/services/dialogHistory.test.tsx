import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createBrowserRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { useBackToClose } from '../../hooks/useBackToClose';
import { connectDialogHistory } from '../../services/dialogHistory';

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 250)));
const move = async (steps: number) => {
  window.history.go(steps);
  await settle();
};

function Menu({ open, onClose }: { open: boolean; onClose: () => void }) {
  useBackToClose(onClose, open);
  return open ? <p>Menú</p> : null;
}

/** Una hoja con cambios sin guardar: al cerrarla pregunta. */
function AskingSheet({ onClose }: { onClose: () => void }) {
  const [asking, setAsking] = useState(false);
  useBackToClose(() => {
    onClose();
    // Al momento, como en la app: `act` lo dejaría para el final.
    flushSync(() => setAsking(true));
  });
  return <Menu open={asking} onClose={() => flushSync(() => setAsking(false))} />;
}

it('«Atrás» con la pregunta de una hoja encima cierra la pregunta y deja la hoja', async () => {
  const onClose = vi.fn();
  const view = render(<AskingSheet onClose={onClose} />);
  await settle();
  for (let round = 1; round <= 2; round += 1) {
    await move(-1);
    expect(screen.getByText('Menú')).toBeInTheDocument();
    await move(-1);
    expect(screen.queryByText('Menú')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(round);
  }
  view.unmount();
  await settle();
  expect(window.history.state?.porrappDialog).toBeUndefined();
});

it('«Adelante» hasta un menú ya cerrado no cierra la hoja que sigue abierta', async () => {
  const onClose = vi.fn();
  const both = (menu: boolean) => (
    <>
      <Menu open onClose={onClose} />
      <Menu open={menu} onClose={() => {}} />
    </>
  );
  const view = render(both(false));
  await settle();
  const sheet: unknown = window.history.state;
  view.rerender(both(true));
  await settle();
  view.rerender(both(false));
  await settle();
  expect(window.history.state).toEqual(sheet);

  await move(1);
  expect(onClose).not.toHaveBeenCalled();
  expect(window.history.state).toEqual(sheet);

  await move(-1);
  expect(onClose).toHaveBeenCalledOnce();
  view.unmount();
  await settle();
});

it('una hoja que cambia la dirección al cerrarse tras preguntar no deja la anterior en la pantalla', async () => {
  window.history.replaceState(null, '', '/mis-ligas?gestionar=7');
  const router = createBrowserRouter([{ path: '*', element: null }]);
  connectDialogHistory(router);
  const view = render(<AskingSheet onClose={() => {}} />);
  await settle();
  await move(-1);
  expect(screen.getByText('Menú')).toBeInTheDocument();

  // «Salir»: se cierran la pregunta y la hoja, y la pantalla quita su parámetro.
  await router.navigate('/mis-ligas', { replace: true });
  view.unmount();
  await settle();
  expect(window.location.search).toBe('');
  expect(router.state.location.search).toBe('');
  router.dispose();
});

it('en una página recién abierta, tampoco si antes se dijo «Seguir aquí»', async () => {
  window.history.replaceState(null, '', '/mis-ligas?gestionar=7');
  const router = createBrowserRouter([{ path: '*', element: null }]);
  connectDialogHistory(router);
  const sheet = (asking: boolean) => (
    <>
      <Menu open onClose={() => {}} />
      <Menu open={asking} onClose={() => {}} />
    </>
  );
  const view = render(sheet(false));
  await settle();
  // Primera pregunta: se sigue aquí. Segunda: se sale.
  view.rerender(sheet(true));
  await settle();
  view.rerender(sheet(false));
  await settle();
  view.rerender(sheet(true));
  await settle();
  view.rerender(sheet(false));
  await router.navigate('/mis-ligas', { replace: true });
  view.unmount();
  await settle();
  expect(window.location.search).toBe('');
  expect(router.state.location.search).toBe('');
  router.dispose();
});

it('lo apuntado con un diálogo abierto sigue tras recargar la página', async () => {
  const page = { key: 'pantalla', idx: 0 };
  window.history.replaceState(page, '');
  const before = await import('../../services/dialogHistory');
  const leave = before.enterDialog(() => {});
  before.patchPageState({ manageTab: 'matches' });
  const dialog: unknown = window.history.state;
  leave();
  await settle();

  // Recargar: el módulo empieza de cero sobre la entrada del diálogo, con la de la pantalla sin apuntar.
  window.history.replaceState(page, '');
  window.history.pushState(dialog, '');
  vi.resetModules();
  const after = await import('../../services/dialogHistory');
  const router = createBrowserRouter([{ path: '*', element: null }]);
  after.connectDialogHistory(router);
  await settle();
  expect(window.history.state).not.toHaveProperty('porrappDialog');
  expect(window.history.state).toHaveProperty('manageTab', 'matches');
  router.dispose();
});
