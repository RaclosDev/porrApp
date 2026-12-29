import { appState } from '../context/leagueDataMock';
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import CustomBracket from '../../pages/CustomBracket';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import { queryClient } from '../../services/queryClient';
import { trackDraft } from '../../services/pendingDrafts';
import { draftKey } from '../../utils/drafts';
import * as leaguePredictions from '../../hooks/useLeaguePredictions';
import { appStateWith } from '../context/fixtures';
import type { Match } from '../../types/api';

vi.mock('../../services/api');
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), {
    success: vi.fn(() => 'aviso'),
    error: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
vi.mock('../../hooks/useLeaguePredictions', () => ({
  useMyLeaguePrediction: vi.fn(),
  useMyPredictionLoad: vi.fn(),
}));

const knockout = (id: number, home: string, away: string, fields: Partial<Match> = {}) =>
  ({
    id,
    home,
    away,
    home_team_id: id * 2,
    away_team_id: id * 2 + 1,
    round: 'bracket-1',
    finished: false,
    ...fields,
  }) as unknown as Match;

const renderBracket = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CustomBracket />
    </QueryClientProvider>,
  );

/** Pulsa la casilla del equipo en el lienzo de escritorio. */
const pick = (name: string, index = 0) => {
  const board = screen.getAllByRole('button', { name: `Pasar a ${name}` });
  fireEvent.click(board[index]);
};

describe('CustomBracket', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue(undefined);
    vi.mocked(leaguePredictions.useMyPredictionLoad).mockReturnValue({
      loading: false,
      failed: false,
      retry: vi.fn(),
    });
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '10',
        activeGroupCustomCompetition: true,
        activeCompetitionId: null,
        activeGroupPoolFormat: 'KNOCKOUTS_ONLY',
        activeGroupName: 'LOL Worlds 2026',
        activeGroupIsLocked: false,
        activeGroupLockDate: '2026-11-07T00:00:00',
        userName: 'Tester',
      }),
    );
    vi.mocked(api.fetchCustomTeams).mockResolvedValue([]);
  });

  it('la ayuda no se quita al elegir ni al guardar: el cuadro subiría bajo el dedo', async () => {
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([knockout(1, 'T1', 'Gen.G')]);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'FIXED_DATE',
      offsetMinutes: 0,
      lockDate: '2026-11-07T00:00:00+01:00',
      lockedGroups: [],
      lockedPicks: [],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: '2026-11-07T00:00:00+01:00',
    });
    vi.mocked(api.createPrediction).mockImplementation(async () => {
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        id: 1,
        groupId: 10,
        data: { groups: {}, customRounds: [['T1']], champion: 'T1' },
      } as never);
      return undefined as never;
    });
    const help = 'Pulsa un equipo para pasarlo a la siguiente ronda';

    const { unmount } = renderBracket();
    expect(await screen.findByText(help)).toBeInTheDocument();
    pick('T1');
    expect(screen.getByText(help)).toBeInTheDocument();
    expect(await screen.findByText('Guardado', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText(help)).toBeInTheDocument();
    unmount();

    // Al volver con la porra hecha ya no hace falta.
    renderBracket();
    await screen.findAllByRole('button', { name: 'Pasar a T1' });
    expect(screen.queryByText(help)).toBeNull();
  });

  it.each([
    ['FIRST_MATCH', 'Tester', /cuando el administrador ponga fecha al primer partido/, null],
    ['FIRST_MATCH', 'Admin', /al poner fecha al primer partido/, 'Poner fecha'],
    ['FIXED_DATE', 'Tester', /cuando el administrador elija cuándo se cierra/, null],
    ['FIXED_DATE', 'Admin', /al elegir cuándo se cierra/, 'Elegir cierre'],
  ] as const)(
    'sin cierre (%s) no se elige nada, y a %s se le dice qué falta',
    async (mode, who, text, link) => {
      const lock = {
        mode,
        offsetMinutes: 0,
        lockDate: null as string | null,
        lockedGroups: [],
        lockedPicks: [],
        anyLocked: false,
        fullyLocked: false,
        nextLockAt: null,
      };
      appState.mockReturnValue(
        appStateWith({
          activeGroupId: '10',
          userId: '5',
          userName: who,
          activeGroupCustomCompetition: true,
          activeGroupAdminIds: who === 'Admin' ? [5] : [1],
          activeGroupPoolFormat: 'KNOCKOUTS_ONLY',
          activeGroupIsLocked: false,
        }),
      );
      vi.mocked(api.fetchCustomMatches).mockResolvedValue([knockout(1, 'T1', 'Gen.G')]);
      vi.mocked(api.fetchCustomLockState).mockResolvedValue(lock);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <MemoryRouter>
          <QueryClientProvider client={client}>
            <CustomBracket />
          </QueryClientProvider>
        </MemoryRouter>,
      );

      const notice = await screen.findByText(text);
      const slot = screen.getAllByText('T1')[0];
      // Antes del cuadro, no debajo.
      expect(notice.compareDocumentPosition(slot)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(screen.queryByRole('button', { name: 'Pasar a T1' })).toBeNull();
      expect(screen.queryByRole('link')?.textContent ?? null).toBe(link);

      vi.mocked(api.fetchCustomLockState).mockResolvedValue({
        ...lock,
        lockDate: '2099-11-07T00:00:00+01:00',
      });
      await act(() => client.invalidateQueries());
      expect((await screen.findAllByRole('button', { name: 'Pasar a T1' })).length).toBeGreaterThan(
        0,
      );
      expect(screen.queryByText(text)).toBeNull();
    },
  );

  it.each([
    [[], 'Cierra sáb 7 nov, 00:00'],
    [['A'], 'Próximo cierre sáb 7 nov, 00:00'],
  ])('dice cuándo se cierra lo siguiente (grupos cerrados: %s)', async (lockedGroups, text) => {
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([knockout(1, 'T1', 'Gen.G')]);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'FIXED_DATE',
      offsetMinutes: 0,
      lockDate: '2026-11-07T00:00:00',
      lockedGroups,
      lockedPicks: [[false]],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: '2026-11-07T00:00:00',
    });
    renderBracket();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('sin fechas, dice que cada ronda se cierra con su primer resultado', async () => {
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([knockout(1, 'T1', 'Gen.G')]);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'PER_ROUND',
      offsetMinutes: 0,
      lockDate: null,
      lockedGroups: [],
      lockedPicks: [[false]],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: null,
    });
    renderBracket();
    expect(
      await screen.findByText('Cada ronda se cierra con su primer resultado'),
    ).toBeInTheDocument();
  });

  it.each([
    [false, 'ya no puedes enviar la tuya.'],
    [true, 'ahí ya no puedes cambiar la tuya.'],
  ])('a quien movió un partido cerrado se le dice por qué (con porra: %s)', async (sent, end) => {
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([knockout(1, 'T1', 'Gen.G')]);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'PER_MATCH',
      offsetMinutes: 0,
      lockDate: null,
      lockedGroups: [],
      lockedPicks: [[true]],
      anyLocked: true,
      fullyLocked: false,
      nextLockAt: '2099-11-07T00:00:00+01:00',
      ownMove: true,
    });
    if (sent)
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        id: 1,
        groupId: 10,
        data: { groups: {}, customRounds: [['T1']], champion: 'T1' },
      } as never);
    renderBracket();
    expect(await screen.findByText(/^Moviste la fecha o quitaste el resultado/)).toHaveTextContent(
      `de un partido con predicciones ya cerradas: ${end}`,
    );
    expect(screen.queryByText(/La competición ya ha empezado/)).toBeNull();
  });

  it('si falla al releer los cruces, el cuadro que ya se ve sigue ahí', async () => {
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([knockout(1, 'T1', 'Gen.G')]);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'PER_MATCH',
      offsetMinutes: 0,
      lockDate: null,
      lockedGroups: [],
      lockedPicks: [],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: null,
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <CustomBracket />
      </QueryClientProvider>,
    );
    await screen.findAllByRole('button', { name: 'Pasar a T1' });
    vi.mocked(api.fetchCustomMatches).mockRejectedValue(new ApiError(429, 'Demasiadas'));
    await act(() => client.invalidateQueries());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Pasar a T1' }).length).toBeGreaterThan(0);
  });

  it('si falla la primera carga de los cruces, se reintenta desde el aviso', async () => {
    vi.mocked(api.fetchCustomMatches).mockRejectedValue(new ApiError(500, 'Fallo'));
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <CustomBracket />
      </QueryClientProvider>,
    );
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([knockout(1, 'T1', 'Gen.G')]);
    fireEvent.click(retry);
    expect((await screen.findAllByText('Gen.G')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('guarda automáticamente el cuadro completo sin botón al pie', async () => {
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([
      knockout(1, 'T1', 'Gen.G'),
      knockout(2, 'HLE', 'DK'),
      knockout(3, 'BLG', 'TES'),
      knockout(4, 'WBG', 'LNG'),
    ]);
    vi.mocked(api.createPrediction).mockResolvedValue(undefined as never);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'FIXED_DATE',
      offsetMinutes: 0,
      lockDate: '2026-11-07T00:00:00+01:00',
      lockedGroups: [],
      lockedPicks: [],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: '2026-11-07T00:00:00+01:00',
    });

    renderBracket();

    await waitFor(() => expect(api.fetchCustomMatches).toHaveBeenCalledWith(10));
    const left = within(await screen.findByRole('region', { name: 'Cruces del lado izquierdo' }));
    expect(left.getByRole('heading', { name: 'Cuartos' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab', { name: 'Cuartos' })[0]).toBeInTheDocument();
    const center = within(screen.getByRole('region', { name: 'Semifinales y final' }));
    expect(center.getAllByText('Ganador semifinal 1').length).toBeGreaterThan(0);

    pick('T1');
    expect(screen.getAllByRole('button', { name: 'Pasar a T1' })[0]).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    pick('HLE');
    pick('BLG');
    pick('WBG');
    // Semifinales: T1 y BLG pasan a la final.
    fireEvent.click(center.getByRole('button', { name: 'Pasar a T1' }));
    fireEvent.click(center.getByRole('button', { name: 'Pasar a BLG' }));
    // Final.
    fireEvent.click(center.getAllByRole('button', { name: 'Pasar a T1' })[1]);

    // Solo hay un pronóstico por persona: no se pide nombre.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Guardar pronóstico' })).toBeNull();

    await waitFor(() =>
      expect(api.createPrediction).toHaveBeenCalledWith(
        expect.objectContaining({
          prediction: 'Tester',
          customRounds: [['T1', 'HLE', 'BLG', 'WBG'], ['T1', 'BLG'], ['T1']],
          champion: 'T1',
        }),
        '10',
      ),
    );
    expect(await screen.findByText('Guardado')).toBeInTheDocument();

    fireEvent.click(center.getAllByRole('button', { name: 'Pasar a BLG' })[1]);
    await waitFor(() =>
      expect(api.createPrediction).toHaveBeenLastCalledWith(
        expect.objectContaining({ champion: 'BLG' }),
        '10',
      ),
    );
    expect(api.createPrediction).toHaveBeenCalledTimes(2);

    // Repetir una elección no borra las rondas posteriores ya completadas.
    pick('T1');
    expect(center.getAllByRole('button', { name: 'Pasar a BLG' })[1]).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Recorre el cuadro entero con autoguardado: con toda la suite en paralelo supera los 5 s por defecto.
  }, 15_000);

  it('a medias dice qué falta y lo elegido sigue ahí al volver a entrar', async () => {
    localStorage.clear();
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([
      knockout(1, 'T1', 'Gen.G'),
      knockout(2, 'HLE', 'DK'),
    ]);
    vi.mocked(api.createPrediction).mockResolvedValue(undefined as never);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'FIXED_DATE',
      offsetMinutes: 0,
      lockDate: '2026-11-07T00:00:00+01:00',
      lockedGroups: [],
      lockedPicks: [],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: '2026-11-07T00:00:00+01:00',
    });

    const first = renderBracket();
    await screen.findAllByRole('button', { name: 'Pasar a T1' });
    expect(screen.queryByText(/Sin guardar/)).toBeNull();
    pick('T1');
    expect(await screen.findByText('faltan 2 cruces')).toBeInTheDocument();
    first.unmount();

    renderBracket();
    expect(await screen.findByText('faltan 2 cruces')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Pasar a T1' })[0]).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    pick('DK');
    fireEvent.click(screen.getAllByRole('button', { name: 'Pasar a DK' }).at(-1)!);
    await waitFor(() =>
      expect(api.createPrediction).toHaveBeenCalledWith(
        expect.objectContaining({ customRounds: [['T1', 'DK'], ['DK']] }),
        '10',
      ),
    );
    await screen.findByText('Guardado');
    expect(Object.keys(localStorage).filter((key) => key.startsWith('draft_custom'))).toEqual([]);
  });

  it.each([
    ['otra cuenta en el mismo móvil', { userId: '2' }, undefined, false],
    ['otra liga', { activeGroupId: '11' }, undefined, false],
    ['ya guardada desde otro dispositivo', {}, [['Gen.G', 'DK'], ['DK']], true],
  ])('lo elegido a medias no aparece: %s', async (_, session, savedRounds, discarded) => {
    localStorage.clear();
    const base = {
      activeGroupId: '10',
      userId: '1',
      activeGroupCustomCompetition: true,
      activeCompetitionId: null,
      activeGroupPoolFormat: 'KNOCKOUTS_ONLY' as const,
      activeGroupIsLocked: false,
      userName: 'Tester',
    };
    appState.mockReturnValue(appStateWith(base));
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([
      knockout(1, 'T1', 'Gen.G'),
      knockout(2, 'HLE', 'DK'),
    ]);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'FIXED_DATE',
      offsetMinutes: 0,
      lockDate: '2026-11-07T00:00:00+01:00',
      lockedGroups: [],
      lockedPicks: [],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: '2026-11-07T00:00:00+01:00',
    });
    const first = renderBracket();
    await screen.findAllByRole('button', { name: 'Pasar a T1' });
    pick('T1');
    await screen.findByText('faltan 2 cruces');
    first.unmount();
    expect(localStorage.getItem('draft_custom_u1_g10')).toContain('T1');

    appState.mockReturnValue(appStateWith({ ...base, ...session }));
    if (savedRounds) {
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        key: '9',
        data: { customRounds: savedRounds, champion: 'DK' },
      } as never);
    }
    renderBracket();
    const rival = await screen.findAllByRole('button', { name: 'Pasar a T1' });
    await waitFor(() => expect(api.fetchCustomLockState).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(rival[0]).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText(/Sin guardar/)).toBeNull();
    expect(api.createPrediction).not.toHaveBeenCalled();
    expect(localStorage.getItem('draft_custom_u1_g10') === null).toBe(discarded);
  });

  it('en el cierre por partidos bloquea solo los cruces que ya han empezado', async () => {
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
      key: '7',
      predictionName: 'Guardado',
      data: { customRounds: [['T1', 'HLE', 'BLG', 'WBG'], ['T1', 'BLG'], ['T1']] },
    } as unknown as ReturnType<typeof leaguePredictions.useMyLeaguePrediction>);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'PER_MATCH',
      offsetMinutes: 0,
      lockDate: null,
      lockedGroups: [],
      lockedPicks: [[true, false, false, false], [false, false], [false]],
      anyLocked: true,
      fullyLocked: false,
      nextLockAt: null,
    });

    renderBracket();

    expect((await screen.findAllByRole('button', { name: 'Pasar a DK' })).length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText(/Lo que ya ha empezado/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pasar a Gen.G' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Pasar a DK' }).length).toBeGreaterThan(0);
  });

  describe('cuadro completo sin cruces todavía', () => {
    const lock = (fields: object = {}) =>
      vi.mocked(api.fetchCustomLockState).mockResolvedValue({
        mode: 'PER_MATCH',
        offsetMinutes: 0,
        lockDate: null,
        lockedGroups: [],
        lockedPicks: [],
        anyLocked: false,
        fullyLocked: false,
        nextLockAt: null,
        ...fields,
      });
    beforeEach(() => {
      localStorage.clear();
      appState.mockReturnValue(
        appStateWith({
          activeGroupId: '10',
          activeGroupCustomCompetition: true,
          activeCompetitionId: null,
          activeGroupPoolFormat: 'FULL_BRACKET',
          activeGroupName: 'Copa',
          activeGroupIsLocked: false,
          activeGroupLockDate: null,
          userName: 'Tester',
        }),
      );
      vi.mocked(api.fetchCustomTeams).mockResolvedValue([
        { id: 1, name: 'Rojos', groupName: 'A', logoUrl: null },
        { id: 2, name: 'Azules', groupName: 'A', logoUrl: null },
      ]);
      vi.mocked(api.fetchCustomMatches).mockResolvedValue([]);
      vi.mocked(api.createPrediction).mockResolvedValue(undefined as never);
      lock();
    });
    const savedGroups = () =>
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        predictionName: 'Tester',
        data: { groups: { A: ['Rojos', 'Azules'] }, customRounds: [] },
      } as never);

    it('guarda los grupos solos', async () => {
      renderBracket();
      expect(
        await screen.findByText('El cuadro se rellena cuando se creen los cruces.'),
      ).toBeInTheDocument();
      for (const [position, team] of ['Rojos', 'Azules'].entries()) {
        fireEvent.click(
          screen.getByRole('combobox', { name: `Grupo A, ${position + 1}.º clasificado` }),
        );
        fireEvent.click(screen.getByRole('option', { name: team }));
      }
      await waitFor(() => expect(api.createPrediction).toHaveBeenCalled(), { timeout: 3000 });
      expect(vi.mocked(api.createPrediction).mock.calls[0][0]).toMatchObject({
        groups: { A: ['Rojos', 'Azules'] },
        customRounds: [],
      });
    });

    it('con los grupos cerrados deja rellenar el cuadro cuando hay cruces', async () => {
      savedGroups();
      lock({ lockedGroups: ['A'], lockedPicks: [[false]], anyLocked: true });
      vi.mocked(api.fetchCustomMatches).mockResolvedValue([knockout(1, 'Rojos', 'Azules')]);
      renderBracket();
      expect(await screen.findByText(/falta 1 cruce/)).toBeInTheDocument();
      pick('Azules');
      await waitFor(() => expect(api.createPrediction).toHaveBeenCalled(), { timeout: 3000 });
      expect(vi.mocked(api.createPrediction).mock.calls[0][0]).toMatchObject({
        groups: { A: ['Rojos', 'Azules'] },
        customRounds: [['Azules']],
        champion: 'Azules',
      });
    });

    it('con fecha fija se entra con un grupo empezado, que va vacío', async () => {
      vi.mocked(api.fetchCustomTeams).mockResolvedValue([
        { id: 1, name: 'Rojos', groupName: 'A', logoUrl: null },
        { id: 2, name: 'Azules', groupName: 'B', logoUrl: null },
      ]);
      lock({ mode: 'FIXED_DATE', lockDate: '2099-01-01T00:00:00Z', lockedGroups: ['A'] });
      renderBracket();
      fireEvent.click(await screen.findByRole('combobox', { name: 'Grupo B, 1.º clasificado' }));
      fireEvent.click(screen.getByRole('option', { name: 'Azules' }));
      expect(screen.queryByRole('combobox', { name: /Grupo A/ })).toBeNull();
      await waitFor(() => expect(api.createPrediction).toHaveBeenCalled(), { timeout: 3000 });
      expect(vi.mocked(api.createPrediction).mock.calls[0][0].groups).toEqual({ B: ['Azules'] });
    });

    it('si se añaden cruces a un cuadro ya hecho, pide los que faltan', async () => {
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        predictionName: 'Tester',
        data: { groups: { A: ['Rojos', 'Azules'] }, customRounds: [['Rojos', null], [null]] },
      } as never);
      vi.mocked(api.fetchCustomMatches).mockResolvedValue([
        knockout(1, 'Rojos', 'Azules'),
        knockout(2, 'Verdes', 'Lilas'),
      ]);
      renderBracket();
      expect(await screen.findByText(/faltan 2 cruces/)).toBeInTheDocument();
    });

    it('empezado el primer cruce, dice que el cuadro ya no se puede rellenar', async () => {
      savedGroups();
      lock({
        lockedGroups: ['A'],
        lockedPicks: [[true, false], [false]],
        anyLocked: true,
        nextLockAt: '2099-11-08T00:00:00',
      });
      vi.mocked(api.fetchCustomMatches).mockResolvedValue([
        knockout(1, 'Rojos', 'Azules'),
        knockout(2, 'Verdes', 'Lilas'),
      ]);
      renderBracket();
      expect(await screen.findByText(/El cuadro ya ha empezado/)).toBeInTheDocument();
      expect(screen.queryByText(/ierr[ae] /)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Pasar a Verdes' })).toBeNull();
    });
  });

  it('solo eliminatorias: si se añaden cruces a una porra hecha, pide los que faltan y la guarda', async () => {
    localStorage.clear();
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '10',
        activeGroupCustomCompetition: true,
        activeGroupPoolFormat: 'KNOCKOUTS_ONLY',
        activeGroupIsLocked: false,
        userName: 'Tester',
      }),
    );
    vi.mocked(api.createPrediction).mockResolvedValue(undefined as never);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'PER_ROUND',
      offsetMinutes: 0,
      lockDate: null,
      lockedGroups: [],
      lockedPicks: [[false, false], [false]],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: null,
    });
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
      predictionName: 'Tester',
      data: { customRounds: [['Rojos', null], [null]] },
    } as never);
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([
      knockout(1, 'Rojos', 'Azules'),
      knockout(2, 'Verdes', 'Lilas'),
    ]);
    renderBracket();
    expect(await screen.findByText(/faltan 2 cruces/)).toBeInTheDocument();
    pick('Verdes');
    fireEvent.click(screen.getAllByRole('button', { name: 'Pasar a Rojos' }).at(-1)!);
    await waitFor(() => expect(api.createPrediction).toHaveBeenCalled(), { timeout: 3000 });
    expect(vi.mocked(api.createPrediction).mock.calls[0][0]).toMatchObject({
      customRounds: [['Rojos', 'Verdes'], ['Rojos']],
      champion: 'Rojos',
    });
  });

  it('no deja entrar a quien no tiene pronóstico cuando ya se ha cerrado algo', async () => {
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'PER_ROUND',
      offsetMinutes: 0,
      lockDate: null,
      lockedGroups: [],
      lockedPicks: [[true, true, true, true], [false, false], [false]],
      anyLocked: true,
      fullyLocked: false,
      nextLockAt: null,
    });

    renderBracket();

    expect(
      await screen.findByText('La competición ya ha empezado: no se admiten predicciones nuevas.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar pronóstico' })).toBeNull();
  });

  it('marca aciertos y fallos del pronóstico guardado y pasa los descansos solos', async () => {
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
      key: '7',
      predictionName: 'Guardado',
      data: { customRounds: [['Rayo', 'Club', 'Solo']] },
    } as unknown as ReturnType<typeof leaguePredictions.useMyLeaguePrediction>);
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([
      knockout(1, 'Rayo', 'Barrio', { finished: true, winner: 'Rayo' }),
      knockout(2, 'Peña', 'Club', { finished: true, winner: 'Peña' }),
      knockout(3, 'Solo', '', { away_team_id: null }),
    ]);

    renderBracket();

    const left = within(await screen.findByRole('region', { name: 'Cruces del lado izquierdo' }));
    const right = within(screen.getByRole('region', { name: 'Cruces del lado derecho' }));
    // El equipo elegido se sombrea en verde o rojo y cada uno lleva su sello de clasificado o eliminado.
    const hit = left.getByText(/tu predicción, acertada/).closest('.team-slot');
    const miss = left.getByText(/tu predicción, fallada/).closest('.team-slot');
    expect(hit).toHaveClass('is-hit');
    expect(hit).toHaveTextContent('Rayo');
    expect(hit).toHaveTextContent('Clasificado');
    expect(miss).toHaveClass('is-miss');
    expect(miss).toHaveTextContent('Club');
    expect(miss).toHaveTextContent('Eliminado');
    expect(left.getByText('Peña').closest('.team-slot')).toHaveTextContent('Clasificado');
    expect(left.getByText('Barrio').closest('.team-slot')).toHaveClass('is-out');
    expect(screen.getByRole('list', { name: 'Leyenda del cuadro' })).toHaveTextContent(
      /^Acertada.*Fallada$/,
    );
    expect(right.getAllByText('Pasa directo').length).toBeGreaterThan(0);
    // El equipo que descansa no se elige: pasa solo a semifinales.
    expect(right.queryByRole('button', { name: 'Pasar a Solo' })).toBeNull();
    const center = within(screen.getByRole('region', { name: 'Semifinales y final' }));
    expect(center.getAllByText('Solo').length).toBeGreaterThan(0);
    // Al entrar con el pronóstico ya hecho no se muestra ningún aviso.
    expect(toast).not.toHaveBeenCalled();
    expect(screen.queryByText(/guardado/i)).toBeNull();
  });

  it('con el pronóstico completo abre en la ronda que aún tiene partidos por jugar', async () => {
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
      key: '8',
      predictionName: 'Guardado',
      data: { customRounds: [['A', 'C', 'E', 'G'], ['A', 'E'], ['A']] },
    } as unknown as ReturnType<typeof leaguePredictions.useMyLeaguePrediction>);
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([
      knockout(1, 'A', 'B', { finished: true, winner: 'A' }),
      knockout(2, 'C', 'D', { finished: true, winner: 'C' }),
      knockout(3, 'E', 'F'),
      knockout(4, 'G', 'H'),
    ]);

    renderBracket();

    const tabs = within(await screen.findByRole('tablist', { name: 'Rondas del cuadro' }));
    const [first] = tabs.getAllByRole('tab');
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(tabs.getByRole('tab', { name: /Semis y final/ })).toHaveAttribute(
      'aria-selected',
      'false',
    );
  });

  it('en un torneo oficial pronostica sobre los cruces reales con su estado de cierre', async () => {
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '10',
        activeGroupCustomCompetition: false,
        leagueKind: 'ownBracket',
        activeCompetitionExternalId: 'lol.worlds',
        activeGroupPoolFormat: 'FULL_BRACKET',
        activeGroupName: 'Worlds',
        activeGroupIsLocked: false,
        userName: 'Tester',
        allGames: [
          knockout(4, 'BLG', 'DK', { round: 'qf', date: '2026-11-02T10:00:00Z' }),
          knockout(2, 'IG', 'TOP', { round: 'qf', date: '2026-10-31T10:00:00Z' }),
          knockout(1, 'T1', 'KC', { round: 'qf', date: '2026-10-30T10:00:00Z' }),
          knockout(3, 'GEN', 'LYON', { round: 'qf', date: '2026-11-01T10:00:00Z' }),
          knockout(5, 'T1', 'IG', { round: 'group' }),
        ],
      }),
    );
    vi.mocked(api.createPrediction).mockResolvedValue({} as never);
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({
      mode: 'FIXED_DATE',
      offsetMinutes: 0,
      lockDate: '2026-11-07T00:00:00+01:00',
      lockedGroups: [],
      lockedPicks: [],
      anyLocked: false,
      fullyLocked: false,
      nextLockAt: '2026-11-07T00:00:00+01:00',
    });
    renderBracket();

    expect(api.fetchCustomMatches).not.toHaveBeenCalled();
    expect((await screen.findAllByRole('button', { name: 'Pasar a T1' })).length).toBeGreaterThan(
      0,
    );
    expect(api.fetchCustomLockState).toHaveBeenCalledWith(10);
    pick('T1');
    pick('IG');
    pick('GEN');
    pick('BLG');
    const center = within(screen.getByRole('region', { name: 'Semifinales y final' }));
    fireEvent.click(center.getByRole('button', { name: 'Pasar a IG' }));
    fireEvent.click(center.getByRole('button', { name: 'Pasar a BLG' }));
    fireEvent.click(center.getAllByRole('button', { name: 'Pasar a IG' })[1]);

    await waitFor(() => expect(api.createPrediction).toHaveBeenCalled());
    expect(vi.mocked(api.createPrediction).mock.calls[0][0]).toMatchObject({
      customRounds: [['T1', 'IG', 'GEN', 'BLG'], ['IG', 'BLG'], ['IG']],
      champion: 'IG',
    });
  });

  it('si no se sabe qué hay guardado, lo dice en vez de abrir un cuadro vacío', () => {
    const retry = vi.fn();
    vi.mocked(leaguePredictions.useMyPredictionLoad).mockReturnValue({
      loading: false,
      failed: true,
      retry,
    });

    renderBracket();

    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar tu porra guardada.');
    expect(screen.queryByRole('button', { name: /^Pasar a / })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(retry).toHaveBeenCalled();
  });

  it('enseña lo guardado al volver la red aunque la predicción sea la misma', async () => {
    const prediction = (champion: string) =>
      ({ key: '7', data: { customRounds: [['T1', 'DK'], [champion]], champion } }) as never;
    vi.mocked(api.fetchCustomMatches).mockResolvedValue([
      knockout(1, 'T1', 'Gen.G'),
      knockout(2, 'HLE', 'DK'),
    ]);
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue(prediction('T1'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = () => (
      <QueryClientProvider client={client}>
        <CustomBracket />
      </QueryClientProvider>
    );
    const { rerender } = render(page());
    await screen.findByRole('region', { name: 'Semifinales y final' });
    const picked = (name: string) =>
      screen.getAllByText(name).filter((item) => item.closest('.team-slot.is-picked')).length;
    await waitFor(() => expect(picked('T1')).toBeGreaterThan(picked('DK')));

    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue(prediction('DK'));
    rerender(page());
    await waitFor(() => expect(picked('DK')).toBeGreaterThan(picked('T1')));
  });

  describe('al cambiar un ganador', () => {
    const QUARTERS = [
      ['Uno', 'Dos'],
      ['Tres', 'Cuatro'],
      ['Cinco', 'Seis'],
      ['Siete', 'Ocho'],
    ];
    const ROUNDS = [['Uno', 'Tres', 'Cinco', 'Siete'], ['Uno', 'Cinco'], ['Uno']];
    const open = async (lockedPicks: boolean[][]) => {
      localStorage.clear();
      vi.mocked(api.createPrediction).mockResolvedValue(undefined as never);
      vi.mocked(api.fetchCustomMatches).mockResolvedValue(
        QUARTERS.map(([home, away], index) => knockout(index + 1, home, away)),
      );
      vi.mocked(api.fetchCustomLockState).mockResolvedValue({
        mode: 'PER_MATCH',
        offsetMinutes: 0,
        lockDate: null,
        lockedGroups: [],
        lockedPicks,
        anyLocked: true,
        fullyLocked: false,
        nextLockAt: null,
      });
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        key: '7',
        data: { customRounds: ROUNDS, champion: 'Uno' },
      } as never);
      // El mismo cliente que invalidan los envíos.
      queryClient.clear();
      const view = render(
        <QueryClientProvider client={queryClient}>
          <CustomBracket />
        </QueryClientProvider>,
      );
      await screen.findAllByRole('button', { name: 'Pasar a Ocho' });
      return view;
    };
    const lockNow = (lockedPicks: boolean[][], fullyLocked = false) =>
      vi.mocked(api.fetchCustomLockState).mockResolvedValue({
        mode: 'PER_MATCH',
        offsetMinutes: 0,
        lockDate: null,
        lockedGroups: [],
        lockedPicks,
        anyLocked: true,
        fullyLocked,
        nextLockAt: null,
      });
    const sent = () => vi.mocked(api.createPrediction).mock.lastCall?.[0].customRounds;

    it('con un envío en camino no deja tocar lo de antes de ese envío', async () => {
      const view = await open([]);
      view.unmount();
      let done = () => {};
      void trackDraft(
        draftKey('custom', '10', 'Tester'),
        new Promise<void>((resolve) => (done = resolve)),
      );
      render(
        <QueryClientProvider client={queryClient}>
          <CustomBracket />
        </QueryClientProvider>,
      );
      expect(await screen.findByText('Cargando tu predicción…')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Pasar a Ocho' })).not.toBeInTheDocument();

      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        key: '7',
        data: { customRounds: [['Uno', 'Cuatro', 'Cinco', 'Siete'], ['Uno', 'Cinco'], ['Uno']] },
      } as never);
      await act(async () => done());
      await screen.findAllByRole('button', { name: 'Pasar a Ocho' });
      pick('Ocho');
      await waitFor(() =>
        expect(sent()).toEqual([['Uno', 'Cuatro', 'Cinco', 'Ocho'], ['Uno', 'Cinco'], ['Uno']]),
      );
    });

    it('lo que se toca mientras se envía se ve ya y se guarda después, sin perder lo demás', async () => {
      await open([[], [], []]);
      act(() => onlineManager.setOnline(false));
      pick('Cuatro');
      expect(await screen.findByText('Sin enviar')).toBeInTheDocument();
      let done = () => {};
      void trackDraft(
        draftKey('custom', '10', 'Tester'),
        new Promise<void>((resolve) => (done = resolve)),
      );
      act(() => onlineManager.setOnline(true));
      expect(await screen.findByText('Guardando…')).toBeInTheDocument();

      pick('Ocho');
      expect(screen.getAllByRole('button', { name: 'Pasar a Ocho' })[0]).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(api.createPrediction).not.toHaveBeenCalled();

      await act(async () => done());
      await waitFor(
        () =>
          expect(sent()).toEqual([['Uno', 'Cuatro', 'Cinco', 'Ocho'], ['Uno', 'Cinco'], ['Uno']]),
        { timeout: 3000 },
      );
    });

    it('al volver la red sigue en la pestaña que se estaba viendo', async () => {
      await open([[], [], []]);
      const tab = () => screen.getByRole('tab', { name: 'Semis y final' });
      expect(tab()).toHaveAttribute('aria-selected', 'false');
      fireEvent.click(tab());
      act(() => onlineManager.setOnline(false));
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Pasar a Cinco', pressed: false }).at(-1)!,
      );
      expect(await screen.findByText('Sin enviar')).toBeInTheDocument();
      act(() => onlineManager.setOnline(true));
      await waitFor(() => expect(api.createPrediction).toHaveBeenCalled(), { timeout: 3000 });
      expect(tab()).toHaveAttribute('aria-selected', 'true');
    });

    it('si el administrador ha añadido cruces, tras el rechazo los enseña y dice qué falta', async () => {
      await open([[], [], []]);
      vi.mocked(api.createPrediction).mockRejectedValue(new ApiError(400, 'Ronda incompleta'));
      vi.mocked(api.fetchCustomMatches).mockResolvedValue(
        [...QUARTERS, ['Nueve', 'Diez']].map(([home, away], index) =>
          knockout(index + 1, home, away),
        ),
      );
      pick('Ocho');
      expect(await screen.findByText(/falta/, {}, { timeout: 3000 })).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Pasar a Diez' }).length).toBeGreaterThan(0);
      expect(screen.queryByText('Ronda incompleta')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
      expect(api.createPrediction).toHaveBeenCalledTimes(1);
    });

    it('si falla el guardado, «Reintentar» no ocupa sitio encima del cuadro', async () => {
      await open([[], [], []]);
      vi.mocked(api.createPrediction).mockRejectedValue(new ApiError(500, 'Fallo'));
      pick('Ocho');
      const retry = await screen.findByRole('button', { name: 'Reintentar' }, { timeout: 3000 });
      // Clase con posición fija (bracket.css).
      expect(retry.closest('.custom-bracket-missing')).not.toBeNull();
    });

    it('si no pasaba de ronda no se borra nada, aunque la otra mitad ya esté cerrada', async () => {
      await open([[true, true, false, false], [true, false], [false]]);
      pick('Ocho');
      await waitFor(() =>
        expect(sent()).toEqual([['Uno', 'Tres', 'Cinco', 'Ocho'], ['Uno', 'Cinco'], ['Uno']]),
      );
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('borra solo su camino, y «Deshacer» lo devuelve', async () => {
      await open([[false, false, false, false], [false, false], [false]]);
      pick('Dos');
      expect(await screen.findByText('faltan 2 cruces')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Pasar a Cinco' })[1]).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const [message] = vi.mocked(toast.success).mock.calls[0];
      render((message as (shown: object) => React.ReactElement)({ id: 'x' }));
      expect(screen.getByText('Se han borrado 2 elecciones posteriores')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
      await waitFor(() => expect(sent()).toEqual(ROUNDS));
    });

    it('al salir quita el aviso de «Deshacer», y pulsarlo entonces no dice que se ha recuperado', async () => {
      const view = await open([[false, false, false, false], [false, false], [false]]);
      pick('Dos');
      await screen.findByText('faltan 2 cruces');
      const [message] = vi.mocked(toast.success).mock.calls[0];
      view.unmount();
      expect(toast.dismiss).toHaveBeenCalledWith('aviso');

      render((message as (shown: object) => React.ReactElement)({ id: 'aviso' }));
      fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ya no se puede deshacer'));
      expect(toast.success).toHaveBeenCalledTimes(1);
    });

    it('si el cruce ha empezado, repone lo guardado, lo dice y envía el resto', async () => {
      await open([[false, false, false, false], [false, false], [false]]);
      vi.mocked(api.createPrediction).mockImplementation((data) =>
        data.customRounds?.[0][1] === 'Cuatro'
          ? Promise.reject(new ApiError(409, 'Ese cruce ya ha empezado y no se puede cambiar'))
          : Promise.resolve(undefined as never),
      );
      lockNow([[false, true, false, false], [false, false], [false]]);
      pick('Cuatro');
      pick('Ocho');

      await waitFor(
        () => expect(sent()).toEqual([['Uno', 'Tres', 'Cinco', 'Ocho'], ['Uno', 'Cinco'], ['Uno']]),
        { timeout: 4000 },
      );
      expect(toast).toHaveBeenCalledWith(expect.stringContaining('Ya ha empezado'), {
        id: 'closed-part',
      });
      expect(await screen.findByText('Guardado')).toBeInTheDocument();
      expect(screen.queryByText(/no se puede cambiar/)).toBeNull();
      await waitFor(() => expect(localStorage.getItem('draft_custom_uTester_g10')).toBeNull());
    });

    it('a medias, al cerrarse su cruce vuelve el camino guardado', async () => {
      await open([[false, false, false, false], [false, false], [false]]);
      pick('Dos');
      await screen.findByText('faltan 2 cruces');
      lockNow([[true, false, false, false], [false, false], [false]]);
      await act(() => queryClient.invalidateQueries());
      await waitFor(() => expect(sent()).toEqual(ROUNDS));
      expect(toast).toHaveBeenCalledWith(expect.stringContaining('Ya ha empezado'), {
        id: 'closed-part',
      });
      expect(await screen.findByText('Guardado')).toBeInTheDocument();
    });

    it('si se cierra todo, vuelve lo guardado y lo dice', async () => {
      await open([[false, false, false, false], [false, false], [false]]);
      pick('Dos');
      await screen.findByText('faltan 2 cruces');
      lockNow([[true, true, true, true], [true, true], [true]], true);
      await act(() => queryClient.invalidateQueries());
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('ya estaba cerrado'), {
          id: 'closed-10',
        }),
      );
      expect(screen.queryByText(/Sin guardar/)).toBeNull();
      expect(api.createPrediction).not.toHaveBeenCalled();
      expect(Object.keys(localStorage).filter((key) => key.startsWith('draft_custom'))).toEqual([]);
    });

    it('si ese equipo ya está en un cruce cerrado, lo dice y no cambia nada', async () => {
      await open([[false, true, false, false], [true, false], [false]]);
      pick('Dos');
      expect(toast).toHaveBeenCalledWith(
        'Uno ya está en un cruce cerrado: no se puede cambiar',
        expect.anything(),
      );
      expect(screen.getAllByRole('button', { name: 'Pasar a Uno' })[0]).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(screen.queryByText(/Sin guardar/)).toBeNull();
    });
  });
});
