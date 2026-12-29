import { appState } from '../context/leagueDataMock';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GrandPrixPage from '../../components/grandPrix/GrandPrixPage';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import { queryClient } from '../../services/queryClient';
import { useAppStore } from '../../store/useAppStore';
import { unsavedChangesMessage, useUnsavedChangesStore } from '../../utils/unsavedChanges';
import { appStateWith } from '../context/fixtures';
import { chooseOption, getSelectMenu } from '../selectMenu';

vi.mock('../../services/api');
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

const drivers = [1, 2, 3, 4].map((id) => ({ id, name: `Piloto ${id}`, team: 'X' }));
const board = (pick: unknown = null) =>
  ({
    drivers,
    grandsPrix: [
      {
        id: 5,
        name: 'GP de Baréin',
        status: 'SCHEDULED',
        locked: false,
        lockAt: '2099-03-13T16:00:00Z',
        raceAt: '2099-03-14T16:00:00Z',
        gridIds: [1, 2, 3, 4],
        pick,
      },
    ],
  }) as never;
const pick = { first: 1, second: 2, third: 3, pole: 4, fastestLap: null };
const draft = () => localStorage.getItem('draft_race_u3_g64');
const unsaved = () => unsavedChangesMessage(useUnsavedChangesStore.getState());

const open = async () => {
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <GrandPrixPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: /GP de Baréin/ });
  return view;
};
const fill = () => {
  for (const [label, id] of [
    ['1.º', '1'],
    ['2.º', '2'],
    ['3.º', '3'],
    ['Pole', '4'],
  ])
    chooseOption(getSelectMenu(label), id);
};

describe('GrandPrixPage sin conexión', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    queryClient.clear();
    const session = { activeGroupId: '64', userId: '3', userName: 'Luis', isAuthenticated: true };
    useAppStore.setState({ ...session, isDemoMode: false });
    appState.mockReturnValue(appStateWith({ ...session, leagueKind: 'grandPrix' }));
    vi.mocked(api.fetchGrandPrixBoard).mockResolvedValue(board());
    vi.mocked(api.saveGrandPrixPick).mockResolvedValue(board(pick));
    vi.mocked(api.fetchMe).mockResolvedValue({ userId: 3 } as never);
  });
  afterEach(() => {
    onlineManager.setOnline(true);
    useAppStore.setState({ isAuthenticated: false });
  });

  it('dice «Sin enviar», conserva lo elegido al volver a entrar y lo envía al volver la red', async () => {
    const first = await open();
    fill();
    act(() => onlineManager.setOnline(false));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar predicción' }));

    expect(screen.getByRole('button', { name: 'Sin enviar' })).toBeDisabled();
    expect(api.saveGrandPrixPick).not.toHaveBeenCalled();
    // Ya está a salvo: salir no pierde nada y no se pregunta.
    expect(unsaved()).toBeNull();
    first.unmount();

    await open();
    expect(screen.getByRole('button', { name: 'Sin enviar' })).toBeInTheDocument();
    act(() => onlineManager.setOnline(true));

    expect(await screen.findByRole('button', { name: 'Predicción guardada' })).toBeInTheDocument();
    expect(api.saveGrandPrixPick).toHaveBeenCalledTimes(1);
    expect(api.saveGrandPrixPick).toHaveBeenCalledWith('64', 5, pick);
    expect(draft()).toBeNull();
  });

  it('dos carreras guardadas seguidas salen una tras otra', async () => {
    const second = { ...(board(pick) as { grandsPrix: object[] }).grandsPrix[0], id: 6 };
    const both = { ...(board(pick) as object), grandsPrix: [] as object[] };
    both.grandsPrix = [
      { ...second, id: 5 },
      { ...second, name: 'GP de Japón' },
    ];
    vi.mocked(api.fetchGrandPrixBoard).mockResolvedValue(both as never);
    let answer = () => {};
    vi.mocked(api.saveGrandPrixPick).mockImplementation(
      () => new Promise((resolve) => (answer = () => resolve(both as never))),
    );
    await open();
    fireEvent.click(screen.getByRole('button', { name: /GP de Japón/ }));
    for (const menu of screen.getAllByRole('button', { name: /^Pole/ })) chooseOption(menu, '1');
    for (const button of screen.getAllByRole('button', { name: 'Cambiar predicción' }))
      fireEvent.click(button);

    await waitFor(() => expect(api.saveGrandPrixPick).toHaveBeenCalledTimes(1));
    await act(async () => answer());
    await waitFor(() => expect(api.saveGrandPrixPick).toHaveBeenCalledTimes(2));
    await act(async () => answer());
  });

  it('salir sin guardar descarta lo elegido: no se envía al volver la red', async () => {
    const view = await open();
    act(() => onlineManager.setOnline(false));
    fill();
    await waitFor(() => expect(unsaved()).toMatch(/cambios sin guardar/));
    view.unmount();
    act(() => onlineManager.setOnline(true));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(draft()).toBeNull();
    expect(api.saveGrandPrixPick).not.toHaveBeenCalled();
  });
});

it('si no llegan las predicciones de la liga, se pueden volver a pedir', async () => {
  queryClient.clear();
  appState.mockReturnValue(
    appStateWith({
      activeGroupId: '64',
      userId: '3',
      isAuthenticated: true,
      leagueKind: 'grandPrix',
    }),
  );
  vi.mocked(api.fetchGrandPrixBoard).mockResolvedValue({
    drivers,
    grandsPrix: [
      {
        id: 5,
        name: 'GP de Baréin',
        status: 'FINISHED',
        locked: true,
        lockAt: '2020-03-13T16:00:00Z',
        raceAt: '2020-03-14T16:00:00Z',
        gridIds: [1, 2, 3, 4],
        pick,
        result: pick,
      },
    ],
  } as never);
  vi.mocked(api.fetchGrandPrixMemberPicks).mockRejectedValue(new ApiError(400, 'Error'));
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <GrandPrixPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /GP de Baréin/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Predicciones de la liga' }));
  const retry = await screen.findByRole('button', { name: 'Reintentar' });
  vi.mocked(api.fetchGrandPrixMemberPicks).mockResolvedValue([]);
  fireEvent.click(retry);
  expect(await screen.findByText(/Nadie hizo predicción/)).toBeInTheDocument();
});
