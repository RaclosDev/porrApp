import { appState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import LeagueHero from '../../components/league/LeagueHero';

const navigate = vi.fn();
const context = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));

vi.mock(import('react-router-dom'), async (original) => ({
  ...(await original()),
  useNavigate: () => navigate,
}));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(() => context.value as never);
vi.mock('../../components/ActiveLeagueDropdown', () => ({ default: () => null }));
vi.mock('../../components/InviteQr', () => ({ default: () => <p>QR</p> }));

const league = (over: Record<string, unknown> = {}) => ({
  activeGroupId: '9',
  activeGroupName: 'Póker de los sábados',
  activeGroupRules: 'Entrada de 10 €',
  userId: '7',
  userGroups: [{ id: 9, kind: 'POKER', adminUserId: 7, joinCode: 'P0KER8', ...over }],
});

const setup = (props: Partial<Parameters<typeof LeagueHero>[0]> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <LeagueHero fallbackName="Liga" {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  navigate.mockReset();
  context.value = league();
});

it('quien administra tiene Reglas, Invitar y Administrar, que lleva a administrar la liga', () => {
  setup();
  expect(screen.getByRole('button', { name: 'Reglas' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Invitar' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Administrar' }));
  expect(navigate).toHaveBeenCalledWith('/mis-ligas?administrar=9&desde=inicio');
});

it('quien no administra no ve Administrar, ni Invitar si no conoce el código', () => {
  context.value = league({ adminUserId: 8, joinCode: null });
  setup();
  expect(screen.getByRole('button', { name: 'Reglas' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Invitar' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Administrar' })).not.toBeInTheDocument();
});

it('Reglas abre las normas de la liga, sin puntuación si no es una porra', () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: 'Reglas' }));
  expect(screen.getByRole('dialog', { name: 'Póker de los sábados' })).toBeInTheDocument();
  expect(screen.getByText('Entrada de 10 €')).toBeInTheDocument();
  expect(screen.queryByRole('tab')).not.toBeInTheDocument();
});

it('Invitar abre la hoja común con el código; una pantalla puede poner la suya', () => {
  const { unmount } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Invitar' }));
  expect(screen.getByRole('dialog', { name: 'Invitar a la liga' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copiar el código P0KER8' })).toBeInTheDocument();
  unmount();

  const invite = vi.fn();
  setup({ invite });
  fireEvent.click(screen.getByRole('button', { name: 'Invitar' }));
  expect(invite).toHaveBeenCalled();
});

it('Premios solo sale en las porras privadas', () => {
  const { unmount } = setup();
  expect(screen.queryByRole('button', { name: 'Premios' })).not.toBeInTheDocument();
  unmount();
  context.value = league({ kind: 'POOL', publicLeague: true });
  const open = setup();
  expect(screen.queryByRole('button', { name: 'Premios' })).not.toBeInTheDocument();
  open.unmount();
  context.value = league({ kind: 'POOL' });
  setup();
  expect(screen.getByRole('button', { name: 'Premios' })).toBeInTheDocument();
});
