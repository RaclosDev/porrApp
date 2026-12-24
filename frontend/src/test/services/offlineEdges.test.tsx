import { appState } from '../context/leagueDataMock';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Layout from '../../components/Layout';
import ScorerPickCard from '../../components/matchday/ScorerPickCard';
import { useReconnections } from '../../hooks/useBracketAutosave';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import { queryClient } from '../../services/queryClient';
import { myPredictionsQuery } from '../../services/queries';
import { useAppStore } from '../../store/useAppStore';
import { useConfirmStore } from '../../utils/confirmAction';
import { appStateWith } from '../context/fixtures';

vi.mock('../../services/api');
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../components/layout/HeaderActions', () => ({
  default: ({ onLogout }: { onLogout: () => void }) => <button onClick={onLogout}>Salir</button>,
}));

const logout = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  queryClient.clear();
  const session = { userId: '2', userName: 'Ana', isAuthenticated: true };
  useAppStore.setState({ ...session, logout });
  appState.mockReturnValue(appStateWith(session));
});
afterEach(() => {
  onlineManager.setOnline(true);
  useAppStore.setState({ isAuthenticated: false });
});

describe('cerrar sesión', () => {
  const press = () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <Layout>x</Layout>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Salir' })[0]);
  };

  it('sin nada pendiente sale sin preguntar', async () => {
    press();
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
    expect(useConfirmStore.getState().request).toBeNull();
  });

  it.each([true, false])('con algo sin enviar pregunta antes (acepta: %s)', async (accepts) => {
    localStorage.setItem('draft_matchday_u2_g60', '{}');
    press();
    const { request } = useConfirmStore.getState();
    expect(request?.message).toMatch(/sin enviar/);
    expect(logout).not.toHaveBeenCalled();
    await act(async () => request?.resolve(accepts));
    expect(logout).toHaveBeenCalledTimes(accepts ? 1 : 0);
  });
});

it('pichichi sin red: falla y lo dice, conserva lo escrito y no sale solo después', async () => {
  vi.mocked(api.fetchScorerPickState).mockResolvedValue({
    enabled: true,
    inBracket: false,
    locked: false,
    lockAt: null,
    mine: null,
    canResolve: false,
  });
  vi.mocked(api.fetchCompetitionPlayers).mockResolvedValue([]);
  vi.mocked(api.saveScorerPick).mockRejectedValue(new ApiError(0, 'Sin conexión'));
  render(
    <QueryClientProvider client={queryClient}>
      <ScorerPickCard groupId="7" competitionId={1} canEdit />
    </QueryClientProvider>,
  );
  const input = await screen.findByRole('textbox');
  fireEvent.change(input, { target: { value: 'Mbappé' } });
  act(() => onlineManager.setOnline(false));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  expect(await screen.findByText('Sin conexión')).toBeInTheDocument();
  expect(input).toHaveValue('Mbappé');
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  act(() => onlineManager.setOnline(true));
  await act(async () => {});
  expect(api.saveScorerPick).toHaveBeenCalledTimes(1);
});

describe('cuadro abierto y cambios desde otro dispositivo', () => {
  const saved = (pick: string) =>
    vi
      .mocked(api.fetchMyPredictions)
      .mockResolvedValue([{ key: '9', groupId: 7, data: { customRounds: [[pick]] } }] as never);
  const back = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));

  it('al volver a la app se abre con lo último, salvo que aquí haya algo sin enviar', async () => {
    saved('Rayo');
    await queryClient.fetchQuery(myPredictionsQuery(true));
    const { result } = renderHook(() => useReconnections('knockout', '7', '2'));
    await back();
    expect(result.current).toBe(0);

    saved('Betis');
    await back();
    await waitFor(() => expect(result.current).toBe(1));

    localStorage.setItem('draft_knockout_u2_g7', '{"base":"[[],[]]"}');
    saved('Dépor');
    await back();
    expect(result.current).toBe(1);
  });
});
