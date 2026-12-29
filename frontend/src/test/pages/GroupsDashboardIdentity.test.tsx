import { appState } from '../context/leagueDataMock';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { Toaster } from 'react-hot-toast';
import GroupsDashboard from '../../pages/GroupsDashboard';
import { fetchMyGroups, fetchCompetitions } from '../../services/api';
import { appStateWith, group } from '../context/fixtures';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/api')>()),
  fetchMyGroups: vi.fn(),
  fetchCompetitions: vi.fn(),
}));

it('does not offer administration of another user league with the same public name', async () => {
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userId: '2', userName: 'Ana' }));
  vi.mocked(fetchMyGroups).mockResolvedValue([
    group({ name: 'Liga de Ana', adminUserId: 1, adminParticipantName: 'Ana' }),
  ]);
  vi.mocked(fetchCompetitions).mockResolvedValue([]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GroupsDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Más opciones de Liga de Ana' }));
  expect(screen.getByRole('button', { name: 'Miembros de Liga de Ana' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Administrar Liga de Ana' })).not.toBeInTheDocument();
});

it('uses the league card for tracking tournaments and opens them for members', async () => {
  const ctx = appStateWith({
    isAuthenticated: true,
    userId: '7',
    userName: 'Ana',
    changeGroup: vi.fn(),
  });
  appState.mockReturnValue(ctx);
  vi.mocked(fetchMyGroups).mockResolvedValue([
    group({
      id: 30,
      name: 'Poker Sábados',
      kind: 'TOURNAMENT',
      adminUserId: 7,
      joinCode: 'POKER30',
    }),
    group({ id: 31, name: 'Otro torneo', kind: 'TOURNAMENT', adminUserId: 8 }),
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<GroupsDashboard />} />
          <Route path="/torneos/31" element={<h1>Seguimiento del torneo</h1>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const options = await screen.findByRole('button', { name: 'Más opciones de Poker Sábados' });
  const ownerCard = within(options.closest('li')!);
  fireEvent.click(options);
  expect(
    ownerCard.getByRole('button', { name: 'Invitar a Poker Sábados por WhatsApp' }),
  ).toBeVisible();
  expect(
    ownerCard.getByRole('button', { name: 'Copiar enlace de invitación de Poker Sábados' }),
  ).toBeVisible();
  expect(ownerCard.getByRole('button', { name: 'Ver las reglas de esta liga' })).toBeVisible();
  expect(ownerCard.getByRole('button', { name: 'Administrar Poker Sábados' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones de Otro torneo' }));
  expect(screen.getByRole('button', { name: 'Miembros de Otro torneo' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Administrar Otro torneo' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Abrir Otro torneo' }));
  expect(screen.getByRole('heading', { name: 'Seguimiento del torneo' })).toBeVisible();
  expect(ctx.changeGroup).not.toHaveBeenCalled();
});

it('con sesión y sin perfil no pide iniciar sesión: deja reintentar', () => {
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userId: '', userName: '' }));
  vi.mocked(fetchMyGroups).mockResolvedValue([]);
  useAppStore.setState({ profileChecked: true });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GroupsDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(screen.getByText('No se ha podido cargar tu cuenta.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
});

it('al salir de una liga el foco pasa al título', async () => {
  appState.mockReturnValue(
    appStateWith({ isAuthenticated: true, userId: '2', userName: 'Ana', activeGroupId: '1' }),
  );
  const leagues = [group({ id: 1, name: 'Una' }), group({ id: 2, name: 'Otra' })];
  vi.mocked(fetchMyGroups).mockResolvedValue(leagues);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GroupsDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  (await screen.findByRole('button', { name: 'Abrir Otra' })).focus();
  act(() => void client.setQueryData(['myGroups', true], leagues.slice(0, 1)));

  await waitFor(() => expect(screen.getByRole('heading', { name: 'Mis ligas' })).toHaveFocus());
});

it('si te expulsan con el panel abierto, se cierra en vez de fallar al cargar los miembros', async () => {
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userId: '7', userName: 'Ana' }));
  const league = group({ id: 5, name: 'Ajena', adminUserId: 8 });
  const other = group({ id: 6, name: 'Otra', adminUserId: 8 });
  vi.mocked(fetchMyGroups).mockResolvedValue([league, other]);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GroupsDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Más opciones de Ajena' }));
  fireEvent.click(screen.getByRole('button', { name: 'Miembros de Ajena' }));
  expect(screen.getByRole('dialog', { name: 'Ajena' })).toBeInTheDocument();
  act(() => void client.setQueryData(['myGroups', true], [other]));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ajena' })).toBeNull());
});

it('si deja de ser administrador con la gestión abierta, se cierra y se dice', async () => {
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userId: '7', userName: 'Ana' }));
  const own = group({ id: 5, name: 'Copa', adminUserId: 8, adminUserIds: [7, 8] });
  const league = { ...own, customCompetition: true };
  vi.mocked(fetchMyGroups).mockResolvedValue([league]);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/mis-ligas?gestionar=5']}>
        <GroupsDashboard />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('dialog', { name: 'Copa' })).toBeInTheDocument();
  act(() => void client.setQueryData(['myGroups', true], [{ ...league, adminUserIds: [8] }]));
  expect(await screen.findByText('Ya no administras Copa')).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Copa' })).toBeNull();
});

it('si te expulsan del panel abierto desde la portada, cerrar el de otra liga no lleva a la portada', async () => {
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userId: '7', userName: 'Ana' }));
  const league = group({ id: 5, name: 'Ajena', adminUserId: 8, adminUserIds: [8, 7] });
  const other = group({ id: 6, name: 'Otra', adminUserId: 8 });
  vi.mocked(fetchMyGroups).mockResolvedValue([league, other]);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/mis-ligas?administrar=5&desde=inicio']}>
        <Routes>
          <Route path="/" element={<h1>Portada</h1>} />
          <Route path="/mis-ligas" element={<GroupsDashboard />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('dialog', { name: 'Ajena' })).toBeInTheDocument();
  act(() => void client.setQueryData(['myGroups', true], [other]));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ajena' })).toBeNull());

  fireEvent.click(screen.getByRole('button', { name: 'Más opciones de Otra' }));
  fireEvent.click(screen.getByRole('button', { name: 'Miembros de Otra' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar administración de la liga' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Otra' })).toBeNull());
  expect(screen.getByRole('heading', { name: 'Mis ligas' })).toBeInTheDocument();
});

it('la cuota que cambia otro administrador llega al panel abierto', async () => {
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userId: '7', userName: 'Ana' }));
  const league = group({ id: 5, name: 'Mía', adminUserId: 7, entryFee: false });
  vi.mocked(fetchMyGroups).mockResolvedValue([league]);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GroupsDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Más opciones de Mía' }));
  fireEvent.click(screen.getByRole('button', { name: 'Administrar Mía' }));
  expect(await screen.findByRole('switch', { name: /Cuota/ })).not.toBeChecked();
  act(
    () =>
      void client.setQueryData(
        ['myGroups', true],
        [{ ...league, name: 'Otro nombre', entryFee: true, entryFeeNote: '5 € a Olga' }],
      ),
  );

  await waitFor(() => expect(screen.getByRole('switch', { name: /Cuota/ })).toBeChecked());
  expect(screen.getByLabelText('Importe y cómo pagar')).toHaveValue('5 € a Olga');
  expect(screen.queryByText('Cambios sin guardar')).not.toBeInTheDocument();
});

it('lista primero la liga activa, luego las abiertas hace menos y al final las nunca abiertas', async () => {
  appState.mockReturnValue(
    appStateWith({ isAuthenticated: true, userId: '1', userName: 'Ana', activeGroupId: '3' }),
  );
  localStorage.setItem('group_last_visited', JSON.stringify({ 1: 100, 2: 300 }));
  vi.mocked(fetchMyGroups).mockResolvedValue([
    group({ id: 1, name: 'Vieja', createdAt: '2026-01-01T00:00:00Z' }),
    group({ id: 2, name: 'Reciente', createdAt: '2026-01-02T00:00:00Z' }),
    group({ id: 3, name: 'Activa', createdAt: '2026-01-03T00:00:00Z' }),
    group({ id: 4, name: 'Nueva sin abrir', createdAt: '2026-06-01T00:00:00Z' }),
    group({ id: 5, name: 'Antigua sin abrir', createdAt: '2025-06-01T00:00:00Z' }),
  ]);
  vi.mocked(fetchCompetitions).mockResolvedValue([]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GroupsDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'Abrir Vieja' });
  const names = within(screen.getByRole('list'))
    .getAllByRole('button', { name: /^Abrir / })
    .map((button) => button.getAttribute('aria-label'));
  expect(names).toEqual([
    'Abrir Activa',
    'Abrir Reciente',
    'Abrir Vieja',
    'Abrir Nueva sin abrir',
    'Abrir Antigua sin abrir',
  ]);
  localStorage.removeItem('group_last_visited');
});
