import { appState } from '../context/leagueDataMock';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import ActiveLeagueDropdown from '../../components/ActiveLeagueDropdown';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useUnsavedChangesStore } from '../../utils/unsavedChanges';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const mockChangeGroup = vi.fn();
const mockNavigate = vi.fn();
const MUS = { id: 3, name: 'Mus de los jueves', poolFormat: 'MATCH_DAY', kind: 'SCOREBOARD' };
const mockState = vi.hoisted(() => ({
  userGroupsLoaded: true,
  extraGroups: [] as Record<string, unknown>[],
}));

const Providers = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(
  () =>
    ({
      activeGroupId: 1,
      activeGroupName: 'Peña Madridista',
      activeCompetitionName: 'LaLiga EA Sports',
      activeCompetitionFormatType: 'LEAGUE',
      userGroups: [
        {
          id: 1,
          name: 'Peña Madridista',
          competitionName: 'LaLiga EA Sports',
          poolFormat: 'MATCH_DAY',
        },
        {
          id: 2,
          name: 'Amigos Mundial 2026',
          competitionName: 'FIFA World Cup 2026',
          poolFormat: 'TOURNAMENT',
        },
        ...mockState.extraGroups,
      ],
      changeGroup: mockChangeGroup,
      isAuthenticated: true,
      userGroupsLoaded: mockState.userGroupsLoaded,
    }) as never,
);

describe('ActiveLeagueDropdown Component', () => {
  beforeEach(() => {
    mockChangeGroup.mockClear();
    mockNavigate.mockClear();
    mockState.extraGroups = [];
    useUnsavedChangesStore.setState({ pending: new Map() });
  });

  it('Escape cierra el menú y devuelve el foco al botón que lo abrió', () => {
    render(<ActiveLeagueDropdown />, { wrapper: Providers });
    const button = screen.getByRole('button', { name: /Peña Madridista/ });
    fireEvent.click(button);
    screen.getByRole('button', { name: /Amigos Mundial/ }).focus();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('button', { name: /Amigos Mundial/ })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('una liga de juegos de mesa se elige como cualquier otra', async () => {
    mockState.extraGroups = [MUS];
    render(
      <Providers>
        <ActiveLeagueDropdown />
      </Providers>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Peña Madridista/i }));
    expect(await screen.findByText('3 ligas')).toBeInTheDocument();
    expect(screen.getByText('Juego de mesa')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Mus de los jueves/ }));

    await waitFor(() => expect(mockChangeGroup).toHaveBeenCalledWith('3'));
    expect(mockNavigate).toHaveBeenCalledWith('/', { flushSync: true });
  });

  it('reserva el hueco mientras llegan las ligas en vez de enseñar «Crear o unirse»', () => {
    mockState.userGroupsLoaded = false;
    const { container } = render(
      <Providers>
        <ActiveLeagueDropdown />
      </Providers>,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText('Crear o unirse')).not.toBeInTheDocument();
    expect(container.querySelector('.chrome-placeholder')).toHaveAttribute('aria-hidden', 'true');
    mockState.userGroupsLoaded = true;
  });

  it('Despliega el menú al pulsar y ejecuta changeGroup con navegación al inicio y accesibilidad Escape', async () => {
    render(
      <Providers>
        <ActiveLeagueDropdown />
      </Providers>,
    );

    const button = screen.getByRole('button', { name: /Peña Madridista/i });
    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Amigos Mundial 2026')).toBeInTheDocument();

    // Seleccionar otra liga
    fireEvent.click(screen.getByText('Amigos Mundial 2026'));
    await waitFor(() => expect(mockChangeGroup).toHaveBeenCalledWith('2'));
    expect(mockNavigate).toHaveBeenCalledWith('/', { flushSync: true });

    // Comprobar cierre con Escape
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('separa crear liga de unirse con código', () => {
    render(
      <Providers>
        <ActiveLeagueDropdown />
      </Providers>,
    );
    const toggle = screen.getByRole('button', { name: /Peña Madridista/i });

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));
    expect(mockNavigate).toHaveBeenCalledWith('/crear-liga');

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Unirse con código' }));
    expect(mockNavigate).toHaveBeenCalledWith('/mis-ligas?unirse');
  });

  describe('con cambios de predicción sin guardar', () => {
    const openMenuAndPickOtherLeague = () => {
      render(
        <Providers>
          <ConfirmDialog />
          <ActiveLeagueDropdown />
        </Providers>,
      );
      useUnsavedChangesStore.setState({
        pending: new Map([[Symbol('unsaved'), 'Tu predicción tiene cambios sin guardar.']]),
      });
      fireEvent.click(screen.getByRole('button', { name: /Peña Madridista/i }));
      fireEvent.click(screen.getByText('Amigos Mundial 2026'));
    };

    it('pregunta antes de cambiar de liga y «Seguir aquí» se queda en la actual', async () => {
      openMenuAndPickOtherLeague();

      const dialog = await screen.findByRole('alertdialog', { name: '¿Salir sin guardar?' });
      expect(dialog).toHaveAccessibleDescription('Tu predicción tiene cambios sin guardar.');
      expect(mockChangeGroup).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Seguir aquí' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(mockChangeGroup).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(useUnsavedChangesStore.getState().pending.size).toBe(1);
    });

    it('«Salir» cambia de liga y no vuelve a preguntar al ir al inicio', async () => {
      openMenuAndPickOtherLeague();

      fireEvent.click(await screen.findByRole('button', { name: 'Salir' }));

      await waitFor(() => expect(mockChangeGroup).toHaveBeenCalledWith('2'));
      expect(mockNavigate).toHaveBeenCalledWith('/', { flushSync: true });
      expect(useUnsavedChangesStore.getState().pending.size).toBe(0);
    });
  });
});
