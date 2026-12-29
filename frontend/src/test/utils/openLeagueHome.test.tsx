import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';
import {
  createMemoryRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useNavigate,
  useOutletContext,
} from 'react-router-dom';
import { expect, it } from 'vitest';
import { openLeagueHome } from '../../utils/openLeagueHome';

/** Como «Jornadas» y «Mi porra»: con una liga de la otra clase, cada una lleva a la suya. */
function Shell() {
  const [kind, setKind] = useState('matchday');
  const navigate = useNavigate();
  const open = () => openLeagueHome(navigate, () => setKind('bracket'));
  return (
    <>
      <button onClick={() => void open()}>Otra liga</button>
      <Outlet context={kind} />
    </>
  );
}
function Matchdays() {
  return useOutletContext() === 'bracket' ? <Navigate to="/prediction" replace /> : <p>Jornadas</p>;
}

it('al cambiar de liga se acaba en el inicio, aunque la pantalla de antes redirija', async () => {
  const children = [
    { path: '/', element: <p>Inicio</p> },
    { path: '/jornadas', element: <Matchdays /> },
    { path: '/prediction', element: <p>Mi porra</p> },
  ];
  const router = createMemoryRouter([{ element: <Shell />, children }], {
    initialEntries: ['/jornadas'],
  });
  render(<RouterProvider router={router} />);

  await act(async () => screen.getByRole('button').click());

  expect(await screen.findByText('Inicio')).toBeVisible();
  expect(router.state.location.pathname).toBe('/');
  // El enlace directo sigue llevando a la pantalla de su clase.
  await act(() => router.navigate('/jornadas'));
  expect(await screen.findByText('Mi porra')).toBeVisible();
});
