import { appState } from '../../context/leagueDataMock';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SeasonStandingsPicker from '../../../components/season/SeasonStandingsPicker';
import { ApiError } from '../../../services/apiError';
import { queryClient } from '../../../services/queryClient';
import { queryKeys } from '../../../services/queryKeys';
import { trackDraft } from '../../../services/pendingDrafts';
import { draftKey } from '../../../utils/drafts';
import { useAppStore } from '../../../store/useAppStore';
import type { SeasonStandingsPicker as PickerData } from '../../../types/api';

const { createPrediction, fetchSeasonStandings, league } = vi.hoisted(() => ({
  createPrediction: vi.fn(),
  fetchSeasonStandings: vi.fn(),
  league: { id: '1' },
}));

vi.mock('../../../services/api', async (original) => ({
  ...(await original<object>()),
  createPrediction,
  fetchMyPredictions: async () => saved,
}));
vi.mock('../../../services/endpoints/leagues', async (original) => ({
  ...(await original<object>()),
  fetchSeasonStandings,
}));
vi.mock('../../../context/leagueData', () => import('../../context/leagueDataMock'));
appState.mockImplementation(
  () => ({ activeGroupId: league.id, userName: 'Ana', isAuthenticated: true }) as never,
);

const picker = (overrides: Partial<PickerData> = {}): PickerData => ({
  lockAt: '2027-09-08T16:45:00Z',
  locked: false,
  tables: [
    {
      key: '',
      title: null,
      teams: ['Betis', 'Porto', 'Lille'].map((name, index) => ({
        id: index + 1,
        name,
        shortName: null,
        logo: null,
        rank: index + 1,
      })),
      zones: [
        { key: 'direct', label: 'Octavos', tone: 'top', places: 1 },
        { key: 'playoff', label: 'Playoff', tone: 'middle', places: 1 },
      ],
      deducedZone: { key: 'out', label: 'Eliminado', tone: 'bottom', places: 1 },
    },
  ],
  ...overrides,
});

/** Lo guardado: Betis en octavos en la liga 1 y Porto en la 2. */
const saved = [
  { key: 'a', groupId: 1, data: { standings: { '': { direct: [1] } } } },
  { key: 'b', groupId: 2, data: { standings: { '': { direct: [2] } } } },
];

const open = (
  data = picker(),
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  }),
) => {
  client.setQueryData(queryKeys.myPredictions(), saved);
  client.setQueryData(queryKeys.seasonStandings('1'), data);
  client.setQueryData(queryKeys.seasonStandings('2'), data);
  const tree = () => (
    <QueryClientProvider client={client}>
      <SeasonStandingsPicker />
    </QueryClientProvider>
  );
  const view = render(tree());
  return { switchTo: (id: string) => act(() => goTo(id, () => view.rerender(tree()))) };
};
const goTo = (id: string, then: () => void) => {
  league.id = id;
  useAppStore.setState({ activeGroupId: id });
  then();
};
const team = (name: string) => screen.getByRole('button', { name: new RegExp(name) });

describe('predicción de zonas', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    createPrediction.mockReset().mockResolvedValue({});
    goTo('1', () => useAppStore.setState({ isAuthenticated: true }));
  });
  afterEach(() => vi.useRealTimers());

  it('guarda lo elegido y también que se quite el último equipo', async () => {
    open();
    fireEvent.click(team('Betis'));
    await act(() => vi.advanceTimersByTimeAsync(700));

    expect(createPrediction).toHaveBeenCalledWith(expect.objectContaining({ standings: {} }), '1');
  });

  it('al cambiar de liga enseña lo de esa liga, sin arrastrar ni guardar lo de la otra', async () => {
    const { switchTo } = open();
    expect(team('Betis')).toHaveAttribute('data-zone', 'top');

    switchTo('2');
    await act(() => vi.advanceTimersByTimeAsync(700));

    expect(team('Betis')).not.toHaveAttribute('data-zone');
    expect(team('Porto')).toHaveAttribute('data-zone', 'top');
    expect(createPrediction).not.toHaveBeenCalled();
  });

  it('avisa si la zona está llena y deduce la última al completar las demás', () => {
    open();
    fireEvent.click(team('Porto'));
    expect(screen.getByRole('status')).toHaveTextContent('«Octavos» está llena');
    // Sin tapar cómo va el guardado.
    fireEvent.click(team('Betis'));
    fireEvent.click(team('Betis'));
    fireEvent.click(team('Porto'));
    expect(screen.getByRole('status')).toHaveTextContent(/está llena.*(Guardando|Guardado)/);

    fireEvent.click(screen.getByRole('tab', { name: /Playoff/ }));
    fireEvent.click(team('Porto'));
    expect(team('Lille')).toHaveTextContent('Eliminado');
  });

  it('cerrada no se puede tocar, y dice si no se eligió nada', () => {
    open(picker({ locked: true }));
    expect(screen.getByText('Predicción cerrada')).toBeInTheDocument();
    expect(team('Betis')).toBeDisabled();
  });

  it('terminada la fase regular dice qué equipos acertaste, también el deducido', () => {
    const data = picker({ locked: true });
    const [table] = data.tables;
    const finals = ['direct', 'out', 'playoff'];
    table.teams = table.teams.map((item, index) => ({ ...item, finalZone: finals[index] }));
    open(data);
    expect(team('Betis')).toHaveTextContent('Octavos, acertada');
    // Sin las demás zonas completas no se deduce ninguna.
    expect(team('Porto')).not.toHaveTextContent(/acertada|fallada/);
  });

  it('si se cierra con un cambio en camino, vuelve a lo guardado y queda cerrada', async () => {
    vi.useRealTimers();
    createPrediction.mockRejectedValue(new ApiError(409, 'La clasificación ya está cerrada'));
    fetchSeasonStandings.mockResolvedValue(picker({ locked: true }));
    open(picker(), queryClient);
    fireEvent.click(team('Betis'));

    expect(
      await screen.findByText('Predicción cerrada', {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    await waitFor(() => expect(team('Betis')).toHaveAttribute('data-zone', 'top'));
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(localStorage.getItem(draftKey('zones', '1', 'Ana'))).toBeNull();
    expect(createPrediction).toHaveBeenCalledTimes(1);
  });

  it('al volver la red sigue lo elegido a la vista, y lo que se toque entre tanto se envía al acabar', async () => {
    vi.useRealTimers();
    open();
    act(() => onlineManager.setOnline(false));
    fireEvent.click(team('Betis'));
    fireEvent.click(team('Porto'));
    let land = () => {};
    void trackDraft(draftKey('zones', '1', 'Ana'), new Promise<void>((done) => (land = done)));
    act(() => onlineManager.setOnline(true));

    expect(await screen.findByText('Guardando…')).toBeInTheDocument();
    expect(team('Porto')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(team('Porto'));
    fireEvent.click(team('Lille'));
    expect(team('Porto')).toHaveAttribute('aria-pressed', 'false');
    expect(team('Lille')).toHaveAttribute('aria-pressed', 'true');
    expect(createPrediction).not.toHaveBeenCalled();
    await act(async () => land());
    await waitFor(() => expect(createPrediction).toHaveBeenCalled(), { timeout: 3000 });
    expect(createPrediction.mock.lastCall?.[0].standings).toEqual({ '': { direct: [3] } });
  });
});
