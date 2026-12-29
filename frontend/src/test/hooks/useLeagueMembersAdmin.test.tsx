import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLeagueMembersAdmin } from '../../components/league/useLeagueMembersAdmin';
import { ApiError } from '../../services/apiError';
import * as api from '../../services/api';
import { queryKeys } from '../../services/queryKeys';
import type { GroupMember } from '../../types/api';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../services/api', () => ({
  fetchGroupMembers: vi.fn(),
  kickGroupMember: vi.fn(),
  toggleGroupMemberPayment: vi.fn(),
  transferGroupAdmin: vi.fn(),
  setGroupMemberRole: vi.fn(),
}));

const member = (userId: number, participantName: string): GroupMember => ({
  userId,
  participantName,
  role: 'MEMBER',
  paymentStatus: null,
  joinedAt: null,
  isAdmin: false,
  avatarUrl: null,
});
const everyone = [member(1, 'Ana'), member(2, 'Luis'), member(3, 'Marta')];

describe('expulsar a un miembro', () => {
  let client: QueryClient;
  let answer: { resolve: () => void; reject: (reason: unknown) => void };
  const setActionError = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const names = (hook: { result: { current: { members: GroupMember[] } } }) =>
    hook.result.current.members.map((item) => item.participantName);

  const mount = async () => {
    const hook = renderHook(() => useLeagueMembersAdmin(5, setActionError), { wrapper });
    await waitFor(() => expect(hook.result.current.members).toHaveLength(3));
    return hook;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(api.fetchGroupMembers).mockResolvedValue(everyone);
    vi.mocked(api.kickGroupMember).mockReturnValue(
      new Promise((resolve, reject) => {
        answer = { resolve: () => resolve({ status: 'success' }), reject };
      }),
    );
  });

  it('la fila se desvanece al toque y sale de la lista sin esperar al servidor', async () => {
    const hook = await mount();
    act(() => hook.result.current.kickMutation.mutate(3));
    // Empieza a desvanecerse al momento y el diálogo de confirmación ya está cerrado.
    await waitFor(() => expect(hook.result.current.leavingId).toBe(3));
    expect(hook.result.current.kickTargetId).toBeNull();
    await waitFor(() => expect(names(hook)).toEqual(['Ana', 'Luis']));
    expect(api.kickGroupMember).toHaveBeenCalledWith(5, 3);
    expect(toast.success).not.toHaveBeenCalled();
    expect(hook.result.current.leavingId).toBeNull();

    // Un aviso del servidor a mitad de camino aún trae al expulsado: no resucita.
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.groupMembers(5), exact: true });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(names(hook)).toEqual(['Ana', 'Luis']);

    vi.mocked(api.fetchGroupMembers).mockResolvedValue(everyone.slice(0, 2));
    await act(async () => answer.resolve());
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Miembro expulsado')),
    );
    expect(names(hook)).toEqual(['Ana', 'Luis']);
  });

  it('si el servidor lo rechaza, la fila vuelve a su sitio y se avisa', async () => {
    const hook = await mount();
    act(() => hook.result.current.kickMutation.mutate(3));
    await waitFor(() => expect(names(hook)).toEqual(['Ana', 'Luis']));
    await act(async () => answer.reject(new ApiError(409, 'Alguien lo ha cambiado a la vez')));
    await waitFor(() => expect(names(hook)).toEqual(['Ana', 'Luis', 'Marta']));
    expect(toast.error).toHaveBeenCalledWith('Alguien lo ha cambiado a la vez');
    expect(setActionError).toHaveBeenCalledWith('Alguien lo ha cambiado a la vez');
    expect(hook.result.current.leavingId).toBeNull();
    // Y se puede volver a intentar.
    act(() => hook.result.current.kickMutation.mutate(3));
    await waitFor(() => expect(api.kickGroupMember).toHaveBeenCalledTimes(2));
  });

  it('si el servidor falla antes de que acabe el fundido, la fila no llega a salir', async () => {
    const hook = await mount();
    act(() => hook.result.current.kickMutation.mutate(3));
    await act(async () => answer.reject(new ApiError(500, 'Error del servidor')));
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(names(hook)).toEqual(['Ana', 'Luis', 'Marta']);
    expect(hook.result.current.leavingId).toBeNull();
  });

  it('al ceder la liga se cierran las opciones de quien la recibe', async () => {
    vi.mocked(api.transferGroupAdmin).mockResolvedValue({ status: 'success' });
    const hook = await mount();
    act(() => hook.result.current.setOpenMemberId(2));
    act(() => hook.result.current.transferMutation.mutate(2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Has cedido la liga'));
    expect(hook.result.current.openMemberId).toBeNull();
  });

  it('un doble toque envía una sola petición', async () => {
    const hook = await mount();
    act(() => {
      hook.result.current.kickMutation.mutate(3);
      hook.result.current.kickMutation.mutate(3);
    });
    await waitFor(() => expect(names(hook)).toEqual(['Ana', 'Luis']));
    expect(api.kickGroupMember).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve());
  });
});
