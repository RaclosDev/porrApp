import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LeagueMatchesSection from '../../components/groups/LeagueMatchesSection';
import type { Group, MatchSelectionView, SelectableMatch } from '../../types/api';
import { confirmAction } from '../../utils/confirmAction';

vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const api = vi.hoisted(() => ({
  fetchMatchSelection: vi.fn(),
  saveMatchSelection: vi.fn(),
  fetchCompetitions: vi.fn(),
  fetchSelectableMatchesOf: vi.fn(),
}));
vi.mock('../../services/api', () => api);

const match = (id: number, patch: Partial<SelectableMatch>): SelectableMatch => ({
  id,
  round: 'Jornada 12',
  competitionId: 1,
  date: '2099-11-08T21:00:00+01:00',
  homeTeamId: id * 10,
  home: `Local ${id}`,
  homeLogo: null,
  awayTeamId: id * 10 + 1,
  away: `Visitante ${id}`,
  awayLogo: null,
  homeScore: null,
  awayScore: null,
  selected: false,
  closed: false,
  locked: false,
  predictions: 0,
  ...patch,
});

const VIEW: MatchSelectionView = {
  mode: 'CUSTOM',
  teamIds: [],
  includedMatchIds: [1, 2],
  excludedMatchIds: [],
  teams: [],
  matches: [
    match(1, { selected: true, closed: true, locked: true, predictions: 3, round: 'Jornada 11' }),
    match(2, { selected: true, predictions: 4 }),
    match(3, {}),
  ],
  removedPredictions: 0,
  keptMatches: 0,
  competitionIds: [1],
  competitions: [{ id: 1, name: 'LaLiga', externalId: 'esp.1', locked: false }],
};

const COMPETITIONS = [
  { id: 1, name: 'LaLiga', externalId: 'esp.1', formatType: 'LEAGUE', sport: 'FOOTBALL' },
  {
    id: 2,
    name: 'Champions',
    externalId: 'uefa.champions',
    formatType: 'LEAGUE',
    sport: 'FOOTBALL',
  },
];

const group = { id: 9, poolFormat: 'MATCH_DAY', competitionId: 1 } as Group;

const renderSection = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LeagueMatchesSection group={group} />
    </QueryClientProvider>,
  );

describe('LeagueMatchesSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchMatchSelection.mockResolvedValue(VIEW);
    api.saveMatchSelection.mockResolvedValue(VIEW);
    api.fetchCompetitions.mockResolvedValue(COMPETITIONS);
  });

  it('si no carga el calendario deja reintentar', async () => {
    api.fetchMatchSelection.mockRejectedValueOnce(new Error('500'));
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('button', { name: 'Elegir partidos' })).toBeInTheDocument();
  });

  it('pide confirmación antes de borrar predicciones y guarda la nueva selección', async () => {
    vi.mocked(confirmAction).mockResolvedValue(true);
    renderSection();

    expect(await screen.findByText('Elegidos a mano: 2 partidos')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Elegir partidos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Local 2/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Local 3/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar partidos' }));

    await waitFor(() => expect(api.saveMatchSelection).toHaveBeenCalled());
    expect(vi.mocked(confirmAction).mock.calls[0][0].message).toContain('4 predicciones');
    expect(api.saveMatchSelection).toHaveBeenCalledWith(9, {
      mode: 'CUSTOM',
      teamIds: [],
      includedMatchIds: [1, 3],
      competitionIds: [1],
    });
  });

  it('junta partidos de otra competición con el calendario de las dos', async () => {
    api.fetchSelectableMatchesOf.mockResolvedValue({
      ...VIEW,
      competitionIds: [1, 2],
      matches: [
        match(1, { selected: true, round: 'Semana 2099-11-02' }),
        match(2, { selected: true, round: 'Semana 2099-11-02' }),
        match(3, { selected: true, round: 'Semana 2099-11-02' }),
        match(7, { competitionId: 2, selected: true, round: 'Semana 2099-11-02' }),
      ],
    });
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: 'Elegir partidos' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Champions' }));
    await waitFor(() => expect(api.fetchSelectableMatchesOf).toHaveBeenCalledWith([1, 2]));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Local 7/ }));
    expect(screen.getAllByText(/Semana del/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar partidos' }));

    await waitFor(() =>
      expect(api.saveMatchSelection).toHaveBeenCalledWith(9, {
        mode: 'CUSTOM',
        teamIds: [],
        includedMatchIds: [1, 2, 7],
        competitionIds: [1, 2],
      }),
    );
    expect(confirmAction).not.toHaveBeenCalled();
  });

  it('no guarda si se cancela la confirmación', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: 'Elegir partidos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Local 2/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar partidos' }));

    await waitFor(() => expect(confirmAction).toHaveBeenCalled());
    expect(api.saveMatchSelection).not.toHaveBeenCalled();
  });

  it('sin red lo dice enseguida, devuelve el foco y no lo envía al volver', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Elegir partidos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Local 3/ }));
    const save = screen.getByRole('button', { name: 'Guardar partidos' });
    onlineManager.setOnline(false);
    let fail!: () => void;
    api.fetchMatchSelection.mockImplementationOnce(
      () => new Promise((_, reject) => (fail = () => reject(new Error('Sin conexión.')))),
    );
    try {
      save.focus();
      fireEvent.click(save);
      await waitFor(() => expect(save).toBeDisabled());
      // El navegador quita el foco de un botón apagado; jsdom, no.
      save.blur();
      act(() => fail());
      expect(await screen.findByText('Sin conexión.')).toBeInTheDocument();
      expect(save).toHaveFocus();
    } finally {
      await act(async () => onlineManager.setOnline(true));
    }
    expect(api.saveMatchSelection).not.toHaveBeenCalled();
  });

  it('si se cierra mientras lo comprueba, no lo envía', async () => {
    const { unmount } = renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Elegir partidos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Local 3/ }));
    let arrive!: () => void;
    api.fetchMatchSelection.mockImplementationOnce(
      () => new Promise((resolve) => (arrive = () => resolve(VIEW))),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Guardar partidos' }));
    unmount();
    await act(async () => arrive());

    expect(api.saveMatchSelection).not.toHaveBeenCalled();
  });

  it('cuenta las predicciones hechas después de abrir el editor', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    const before = VIEW.matches.map((item) => ({ ...item, predictions: 0 }));
    api.fetchMatchSelection.mockResolvedValueOnce({ ...VIEW, matches: before });
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: 'Elegir partidos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Local 2/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar partidos' }));

    await waitFor(() => expect(confirmAction).toHaveBeenCalled());
    expect(api.saveMatchSelection).not.toHaveBeenCalled();
  });
});
