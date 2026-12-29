import { appState, type AppState } from '../context/leagueDataMock';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readKnownGroups, useGroupsDashboard } from '../../hooks/useGroupsDashboard';
import * as api from '../../services/api';
import { appStateWith, group } from '../context/fixtures';
import { useAppStore } from '../../store/useAppStore';
import { confirmAction } from '../../utils/confirmAction';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn().mockResolvedValue(true) }));
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../services/apiError';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', () => ({
  fetchMyGroups: vi.fn(),
  fetchMyLeagueSummaries: vi.fn(async () => []),
  fetchCompetitions: vi.fn().mockResolvedValue([]),
  fetchGroup: vi.fn(),
  fetchGroupInvitationPreview: vi.fn(),
  createGroup: vi.fn(),
  joinGroup: vi.fn(),
  leaveGroup: vi.fn(),
  updateGroup: vi.fn(),
  deleteGroup: vi.fn(),
  repeatGroup: vi.fn(),
  uploadGroupImage: vi.fn(),
  deleteGroupImage: vi.fn(),
}));

const context = {
  changeGroup: vi.fn(),
  userName: 'Ana',
  userId: '7',
  activeGroupId: '',
  isAuthenticated: true,
};

describe('useGroupsDashboard', () => {
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    appState.mockReturnValue(context as unknown as AppState);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  it('muestra el error sin guardar una lista vacía en la caché y permite reintentar', async () => {
    vi.mocked(api.fetchMyGroups).mockRejectedValueOnce(new ApiError(0, NETWORK_ERROR_MESSAGE));
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });

    await waitFor(() => expect(result.current.groupsError).toBe(NETWORK_ERROR_MESSAGE));
    expect(result.current.groups).toEqual([]);
    expect(client.getQueryData(['myGroups', true])).toBeUndefined();

    vi.mocked(api.fetchMyGroups).mockResolvedValueOnce([
      { id: 1, name: 'Liga A' },
      { id: 2, name: 'Liga B' },
    ] as Awaited<ReturnType<typeof api.fetchMyGroups>>);
    act(() => result.current.retryGroups());

    await waitFor(() => expect(result.current.groups).toHaveLength(2));
    expect(result.current.groupsError).toBe('');
  });

  it('lee las ligas de la consulta compartida myGroups', async () => {
    client.setQueryData(['myGroups', true], [{ id: 5, name: 'Liga en caché' }]);
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });
    expect(result.current.groups).toEqual([{ id: 5, name: 'Liga en caché' }]);
    expect(result.current.loading).toBe(false);
  });

  it('refresca una sola vez la lista de ligas al unirse', async () => {
    const joined = group({ id: 5, name: 'Nueva liga' });
    vi.mocked(api.fetchMyGroups).mockResolvedValue([]);
    vi.mocked(api.joinGroup).mockResolvedValue(joined);
    vi.mocked(api.fetchGroup).mockResolvedValue(joined);
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.mocked(api.fetchMyGroups).mockClear();
    act(() => result.current.setJoinCode('NUEVA'));
    await act(async () => {
      await result.current.handleJoin();
    });
    expect(api.fetchMyGroups).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(['group', '5'])).toEqual(joined);
    expect(context.changeGroup).toHaveBeenCalledWith('5');
  });

  it('al unirse a una liga de juegos de mesa la deja como activa y abre su marcador', async () => {
    const joined = group({ id: 9, name: 'Mus de los jueves', kind: 'SCOREBOARD' });
    vi.mocked(api.fetchMyGroups).mockResolvedValue([]);
    vi.mocked(api.joinGroup).mockResolvedValue(joined);
    vi.mocked(api.fetchGroup).mockResolvedValue(joined);
    const { result } = renderHook(
      () => ({ dashboard: useGroupsDashboard(), location: useLocation() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.dashboard.loading).toBe(false));
    act(() => result.current.dashboard.setJoinCode('MUS123'));
    await act(async () => {
      await result.current.dashboard.handleJoin();
    });
    // Sin jornadas: su inicio es el marcador.
    expect(result.current.location.pathname).toBe('/');
    expect(context.changeGroup).toHaveBeenCalledWith('9');
    expect(result.current.dashboard.joinCode).toBe('');
  });

  it('las ligas de juegos de mesa están en la lista de ligas del usuario', async () => {
    vi.mocked(api.fetchMyGroups).mockResolvedValue([
      group({ id: 1, name: 'Peña de LaLiga' }),
      group({ id: 9, name: 'Mus de los jueves', kind: 'SCOREBOARD' }),
    ]);
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });
    await waitFor(() => expect(result.current.groups).toHaveLength(2));
    expect(result.current.groups[1].name).toBe('Mus de los jueves');
  });

  it('repetir una liga la crea, refresca la lista y deja la nueva como activa', async () => {
    const ended = group({ id: 1, name: 'Amigos', seasonEnded: true, canRepeat: true });
    const repeated = group({ id: 9, name: 'Amigos', season: '2026/27' });
    vi.mocked(api.fetchMyGroups).mockResolvedValue([ended]);
    vi.mocked(api.repeatGroup).mockResolvedValue(repeated);
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.mocked(api.fetchMyGroups).mockClear();
    context.changeGroup.mockClear();

    await act(async () => {
      await result.current.handleRepeatGroup(ended);
    });

    expect(api.repeatGroup).toHaveBeenCalledWith(1);
    expect(api.fetchMyGroups).toHaveBeenCalledTimes(1);
    expect(context.changeGroup).toHaveBeenCalledWith('9');
    expect(result.current.error).toBe('');
  });

  it('sin confirmar no se repite la liga', async () => {
    vi.mocked(api.fetchMyGroups).mockResolvedValue([]);
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });

    await act(async () => {
      await result.current.handleRepeatGroup(group({ id: 1 }));
    });

    expect(api.repeatGroup).not.toHaveBeenCalled();
  });

  it('si repetir la liga falla, enseña el motivo y no cambia de liga', async () => {
    vi.mocked(api.fetchMyGroups).mockResolvedValue([group({ id: 1 }), group({ id: 2 })]);
    vi.mocked(api.repeatGroup).mockRejectedValue(
      new ApiError(400, 'La temporada de esta liga aún no ha terminado'),
    );
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });
    await waitFor(() => expect(result.current.groups).toHaveLength(2));
    context.changeGroup.mockClear();

    await act(async () => {
      await result.current.handleRepeatGroup(group({ id: 1 }));
    });

    expect(result.current.error).toBe('La temporada de esta liga aún no ha terminado');
    expect(toast.error).toHaveBeenCalledWith('La temporada de esta liga aún no ha terminado');
    expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({ tone: 'neutral' }));
    expect(context.changeGroup).not.toHaveBeenCalled();
  });

  it('trata un knownGroups corrupto como lista vacía', () => {
    localStorage.setItem('knownGroups', '{no es json');
    expect(readKnownGroups()).toEqual([]);
    localStorage.setItem('knownGroups', '[3, "4"]');
    expect(readKnownGroups()).toEqual(['3', '4']);
  });
  it.each(['leave', 'delete'] as const)(
    'a late %s does not clear a newer league selection',
    async (operation) => {
      let finish!: () => void;
      const pending = new Promise<void>((resolve) => {
        finish = resolve;
      });
      vi.mocked(api.leaveGroup).mockReturnValue(pending.then(() => ({ status: 'success' })));
      vi.mocked(api.deleteGroup).mockReturnValue(pending.then(() => ({ status: 'success' })));
      vi.mocked(api.fetchMyGroups).mockResolvedValue([group({ id: 1 }), group({ id: 2 })]);
      const changeGroup = vi.fn();
      appState.mockReturnValue(
        appStateWith({ isAuthenticated: true, userName: 'Ana', activeGroupId: '1', changeGroup }),
      );
      useAppStore.setState({ activeGroupId: '1' });
      const { result } = renderHook(() => useGroupsDashboard(), { wrapper });
      let action!: Promise<unknown>;
      act(() => {
        action =
          operation === 'leave'
            ? result.current.handleLeaveGroup(1, 'A')
            : result.current.handleDeleteGroup(1, 'A', { skipConfirm: true });
      });
      useAppStore.setState({ activeGroupId: '2' });
      await act(async () => {
        finish();
        await action;
      });
      expect(changeGroup).not.toHaveBeenCalledWith(null);
    },
  );

  it('al salir quita la liga de la lista en caché para que se abra sola la más reciente', async () => {
    vi.mocked(api.leaveGroup).mockResolvedValue({ status: 'success' });
    vi.mocked(api.fetchMyGroups).mockResolvedValue([group({ id: 1 }), group({ id: 2 })]);
    const changeGroup = vi.fn();
    appState.mockReturnValue(
      appStateWith({ isAuthenticated: true, userName: 'Ana', activeGroupId: '1', changeGroup }),
    );
    useAppStore.setState({ activeGroupId: '1' });
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });
    await waitFor(() => expect(result.current.groups).toHaveLength(2));
    vi.mocked(api.fetchMyGroups).mockResolvedValue([group({ id: 2 })]);

    await act(async () => {
      await result.current.handleLeaveGroup(1, 'A');
    });

    expect(confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Perderás tus predicciones en esta liga.' }),
    );
    expect(api.leaveGroup).toHaveBeenCalledWith(1);
    await waitFor(() => expect(result.current.groups.map((g) => g.id)).toEqual([2]));
    // La nueva liga la elige useLeagueDataEffects; aquí no se deja la app sin liga.
    expect(changeGroup).not.toHaveBeenCalledWith(null);
  });

  describe('salir de una liga al instante', () => {
    let answer: { resolve: () => void; reject: (reason: unknown) => void };
    const start = async (activeGroupId = '1') => {
      vi.mocked(api.leaveGroup).mockReturnValue(
        new Promise((resolve, reject) => {
          answer = { resolve: () => resolve({ status: 'success' }), reject };
        }),
      );
      vi.mocked(api.fetchMyGroups).mockResolvedValue([
        group({ id: 1 }),
        group({ id: 2 }),
        group({ id: 3 }),
      ]);
      const changeGroup = vi.fn();
      appState.mockReturnValue(
        appStateWith({ isAuthenticated: true, userName: 'Ana', activeGroupId, changeGroup }),
      );
      useAppStore.setState({ activeGroupId });
      const hook = renderHook(() => useGroupsDashboard(), { wrapper });
      await waitFor(() => expect(hook.result.current.groups).toHaveLength(3));
      return { ...hook, changeGroup };
    };
    const ids = (hook: Awaited<ReturnType<typeof start>>) =>
      hook.result.current.groups.map((g) => g.id);

    it('la liga sale de la lista al confirmar, sin esperar al servidor, y se queda fuera', async () => {
      const hook = await start();
      let action!: Promise<unknown>;
      act(() => {
        action = hook.result.current.handleLeaveGroup(1, 'A');
      });
      await waitFor(() => expect(ids(hook)).toEqual([2, 3]));
      expect(api.leaveGroup).toHaveBeenCalledTimes(1);
      // Un aviso del servidor a mitad de camino trae aún la lista vieja: no resucita la liga.
      await act(async () => {
        await client.invalidateQueries({ queryKey: ['myGroups', true], exact: true });
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(ids(hook)).toEqual([2, 3]);
      vi.mocked(api.fetchMyGroups).mockResolvedValue([group({ id: 2 }), group({ id: 3 })]);
      await act(async () => {
        answer.resolve();
        await action;
      });
      await waitFor(() => expect(ids(hook)).toEqual([2, 3]));
      expect(toast.success).toHaveBeenCalledWith('Has abandonado la liga «A».');
    });

    it('si el servidor lo rechaza, la liga vuelve a la lista, vuelve a ser la activa y avisa', async () => {
      const hook = await start();
      let action!: Promise<unknown>;
      act(() => {
        action = hook.result.current.handleLeaveGroup(1, 'A');
      });
      await waitFor(() => expect(ids(hook)).toEqual([2, 3]));
      // La app abre sola la más reciente de las que quedan.
      useAppStore.setState({ activeGroupId: '2' });
      await act(async () => {
        answer.reject(new ApiError(500, 'Error del servidor'));
        await action;
      });
      expect(ids(hook)).toEqual([1, 2, 3]);
      expect(hook.changeGroup).toHaveBeenCalledWith('1');
      expect(hook.result.current.error).toBe('Error del servidor');
      expect(toast.error).toHaveBeenCalledWith('Error del servidor');
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('si mientras tanto el usuario eligió otra liga, el fallo no se la quita', async () => {
      const hook = await start();
      let action!: Promise<unknown>;
      act(() => {
        action = hook.result.current.handleLeaveGroup(1, 'A');
      });
      await waitFor(() => expect(ids(hook)).toEqual([2, 3]));
      useAppStore.setState({ activeGroupId: '2' });
      useAppStore.setState({ activeGroupId: '3' });
      await act(async () => {
        answer.reject(new ApiError(409, 'Conflicto'));
        await action;
      });
      expect(ids(hook)).toEqual([1, 2, 3]);
      expect(hook.changeGroup).not.toHaveBeenCalled();
    });

    it('si no era la activa, un fallo no cambia de liga', async () => {
      const hook = await start('2');
      let action!: Promise<unknown>;
      act(() => {
        action = hook.result.current.handleLeaveGroup(1, 'A');
      });
      await waitFor(() => expect(ids(hook)).toEqual([2, 3]));
      await act(async () => {
        answer.reject(new ApiError(500, 'Error del servidor'));
        await action;
      });
      expect(ids(hook)).toEqual([1, 2, 3]);
      expect(hook.changeGroup).not.toHaveBeenCalled();
    });

    it('un doble toque envía una sola petición', async () => {
      const hook = await start();
      let first!: Promise<unknown>;
      let second!: Promise<unknown>;
      act(() => {
        first = hook.result.current.handleLeaveGroup(1, 'A');
        second = hook.result.current.handleLeaveGroup(1, 'A');
      });
      await waitFor(() => expect(ids(hook)).toEqual([2, 3]));
      await act(async () => {
        answer.resolve();
        await Promise.all([first, second]);
      });
      expect(api.leaveGroup).toHaveBeenCalledTimes(1);
    });

    it('sin confirmar, no cambia nada ni se envía', async () => {
      const hook = await start();
      vi.mocked(confirmAction).mockResolvedValueOnce(false);
      await act(async () => {
        await hook.result.current.handleLeaveGroup(1, 'A');
      });
      expect(ids(hook)).toEqual([1, 2, 3]);
      expect(api.leaveGroup).not.toHaveBeenCalled();
    });
  });

  it.each([0, 500, 404])(
    'only removes a remembered guest league on definitive not-found (%s)',
    async (status) => {
      localStorage.setItem('knownGroups', '["5"]');
      appState.mockReturnValue(appStateWith({ userName: 'Invitado', isAuthenticated: false }));
      vi.mocked(api.fetchGroup).mockRejectedValue(new ApiError(status, 'Unavailable'));
      renderHook(() => useGroupsDashboard(), { wrapper });
      await waitFor(() => expect(api.fetchGroup).toHaveBeenCalledWith('5'));
      await act(async () => {
        await Promise.resolve();
      });
      expect(readKnownGroups()).toEqual(status === 404 ? [] : ['5']);
    },
  );

  it('el error de un código se quita sin tocar los demás avisos', async () => {
    vi.mocked(api.fetchMyGroups).mockResolvedValue([]);
    vi.mocked(api.joinGroup).mockRejectedValue(new ApiError(404, 'Ese código no existe'));
    const { result } = renderHook(() => useGroupsDashboard(), { wrapper });
    act(() => result.current.setJoinCode('MALO12'));
    await act(async () => {
      await result.current.handleJoin();
    });
    expect(result.current.error).toBe('Ese código no existe');
    expect(result.current.joinFailed).toBe(true);
    act(() => result.current.clearJoinError());
    expect(result.current.error).toBe('');
    expect(result.current.joinFailed).toBe(false);
  });
});
