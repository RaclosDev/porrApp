import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LeagueLockSection from '../../components/groups/LeagueLockSection';
import { SectionDraftContext } from '../../components/league/sectionDraft';
import { answerConfirm, useConfirmStore } from '../../utils/confirmAction';
import type { Group } from '../../types/api';
import { getSelectMenu, chooseOption } from '../selectMenu';

const api = vi.hoisted(() => ({
  fetchCustomLockState: vi.fn(),
  fetchLockClosing: vi.fn(),
  setCustomLockConfig: vi.fn(),
}));

vi.mock('../../services/api', () => api);

const LOCK_STATE = {
  mode: 'FIXED_DATE',
  offsetMinutes: 0,
  lockDate: '2026-11-10T09:00:00',
  lockedGroups: [],
  lockedPicks: [],
  anyLocked: false,
  fullyLocked: false,
  nextLockAt: null,
};

const group = (externalId: string, overrides: Partial<Group> = {}): Group => ({
  id: 8,
  name: 'LOL Worlds 2026',
  joinCode: 'XYZ',
  adminParticipantName: 'Raclos',
  adminUserId: 1,
  createdAt: null,
  competitionId: 19,
  competitionExternalId: externalId,
  customCompetition: false,
  competitionName: 'Worlds',
  formatType: 'TOURNAMENT',
  poolFormat: 'KNOCKOUTS_ONLY',
  pichichi: false,
  lockDate: '2026-11-10T09:00:00',
  isLocked: false,
  rules: null,
  imageUrl: null,
  ...overrides,
});

describe('LeagueLockSection', () => {
  beforeEach(() => {
    api.fetchCustomLockState.mockReset().mockResolvedValue(LOCK_STATE);
    api.fetchLockClosing
      .mockReset()
      .mockResolvedValue({ matches: 0, ties: 0, groups: 0, standings: false });
    api.setCustomLockConfig
      .mockReset()
      .mockImplementation((_id: number, config: object) =>
        Promise.resolve({ ...LOCK_STATE, ...config }),
      );
  });

  const setup = (externalId: string, overrides: Partial<Group> = {}) =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <LeagueLockSection group={group(externalId, overrides)} />
      </QueryClientProvider>,
    );

  it('si no carga el cierre lo dice y deja reintentar', async () => {
    api.fetchCustomLockState.mockRejectedValueOnce(new Error('500'));
    setup('lol.worlds');

    expect(await screen.findByText('No se pudo cargar el cierre.')).toBeInTheDocument();
    expect(screen.queryByText('Sin fijar')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('radio', { name: 'Por partidos' })).toBeInTheDocument();
  });

  it('sigue el cierre que ponga otro administrador, salvo que se esté cambiando aquí', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <LeagueLockSection group={group('lol.worlds')} />
      </QueryClientProvider>,
    );
    const perMatch = await screen.findByRole('radio', { name: 'Por partidos' });
    const refresh = (state: object) => {
      api.fetchCustomLockState.mockResolvedValue({ ...LOCK_STATE, ...state });
      return act(() => client.invalidateQueries());
    };

    await refresh({ mode: 'PER_MATCH', offsetMinutes: 60, lockDate: null });
    await waitFor(() => expect(perMatch).toBeChecked());
    const amount = screen.getByRole('spinbutton');
    expect(amount).toHaveValue(1);

    fireEvent.change(amount, { target: { value: '5' } });
    await refresh({ mode: 'PER_MATCH', offsetMinutes: 120, lockDate: null });
    expect(amount).toHaveValue(5);
  });

  it('un margen demasiado largo lo dice, y con fecha fija ya no estorba', async () => {
    setup('lol.worlds');
    fireEvent.click(await screen.findByRole('radio', { name: 'Por partidos' }));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1000' } });
    expect(screen.getByText('El margen máximo es de 30 días.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar cierre' })).toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: /fecha/i }));
    fireEvent.change(screen.getByLabelText('Fecha y hora de cierre'), {
      target: { value: '2027-05-01T20:00' },
    });
    expect(screen.getByRole('button', { name: 'Guardar cierre' })).toBeEnabled();
  });

  it('si se cierra mientras cuenta lo que cerraría, no lo envía ni pregunta', async () => {
    const { unmount } = setup('lol.worlds');
    fireEvent.click(await screen.findByRole('radio', { name: 'Por partidos' }));
    let arrive!: (closing: object) => void;
    api.fetchLockClosing.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    unmount();
    await act(async () => arrive({ matches: 0, ties: 0, groups: 0, standings: false }));

    expect(api.setCustomLockConfig).not.toHaveBeenCalled();
  });

  it('una liga oficial con cuadro propio puede cerrar por partidos', async () => {
    setup('lol.worlds');

    fireEvent.click(await screen.findByRole('radio', { name: 'Por partidos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cierre' }));

    await waitFor(() =>
      expect(api.setCustomLockConfig).toHaveBeenCalledWith(8, {
        mode: 'PER_MATCH',
        offsetMinutes: 0,
        lockDate: null,
      }),
    );
  });

  it('el Mundial solo ofrece cerrar en una fecha o en el primer partido', async () => {
    setup('fifa.world', { groupTournament: true });

    expect(
      await screen.findByRole('radio', { name: 'Al empezar el primer partido' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Por partidos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Por rondas' })).not.toBeInTheDocument();
  });

  it('una liga por jornadas cierra cada día la víspera', async () => {
    api.fetchCustomLockState.mockResolvedValue({
      ...LOCK_STATE,
      mode: 'PER_MATCH',
      lockDate: null,
    });
    setup('esp.1', { formatType: 'LEAGUE', poolFormat: 'MATCH_DAY', lockDate: null });

    fireEvent.click(await screen.findByRole('radio', { name: 'Por días' }));
    expect(screen.getByRole('radio', { name: 'Por jornadas' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'En una fecha fija' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Margen antes del primer partido'), {
      target: { value: '1' },
    });
    chooseOption(getSelectMenu('Unidad del margen'), 'days');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cierre' }));

    await waitFor(() =>
      expect(api.setCustomLockConfig).toHaveBeenCalledWith(8, {
        mode: 'PER_DAY',
        offsetMinutes: 1440,
        lockDate: null,
      }),
    );
  });

  it('si el cierre nuevo cierra ya partidos abiertos, lo pregunta antes de guardar', async () => {
    api.fetchCustomLockState.mockResolvedValue({
      ...LOCK_STATE,
      mode: 'PER_MATCH',
      lockDate: null,
    });
    api.fetchLockClosing.mockResolvedValue({ matches: 3, ties: 0, groups: 0, standings: false });
    setup('esp.1', { formatType: 'LEAGUE', poolFormat: 'MATCH_DAY', lockDate: null });
    fireEvent.click(await screen.findByRole('radio', { name: 'Por días' }));
    const guardar = screen.getByRole('button', { name: 'Guardar cierre' });

    fireEvent.click(guardar);
    await waitFor(() =>
      expect(useConfirmStore.getState().request?.message).toBe(
        'Se cierran ya 3 partidos y no se puede deshacer.',
      ),
    );
    await act(async () => answerConfirm(false));
    expect(api.setCustomLockConfig).not.toHaveBeenCalled();

    fireEvent.click(guardar);
    await waitFor(() => expect(useConfirmStore.getState().request).not.toBeNull());
    await act(async () => answerConfirm(true));
    expect(api.setCustomLockConfig).toHaveBeenCalledOnce();
  });

  it('si nada de lo que cierra tiene predicciones, no dice que no se pueda deshacer', async () => {
    api.fetchLockClosing.mockResolvedValue({
      matches: 1,
      ties: 0,
      groups: 0,
      standings: false,
      reversible: true,
    });
    setup('lol.worlds');
    fireEvent.click(await screen.findByRole('radio', { name: 'Por partidos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    await waitFor(() =>
      expect(useConfirmStore.getState().request?.message).toBe('Se cierra ya 1 partido.'),
    );
    await act(async () => answerConfirm(false));
  });

  it('si no se puede saber qué cerraría, no guarda y lo dice', async () => {
    api.fetchLockClosing.mockRejectedValue(new Error('Sin conexión'));
    setup('lol.worlds');
    fireEvent.click(await screen.findByRole('radio', { name: 'Por partidos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    expect(await screen.findByText('Sin conexión')).toBeInTheDocument();
    expect(api.setCustomLockConfig).not.toHaveBeenCalled();
  });

  it('avisa de que el margen cambiado está sin guardar hasta que se guarda', async () => {
    const report = vi.fn();
    api.fetchCustomLockState.mockResolvedValue({
      ...LOCK_STATE,
      mode: 'PER_MATCH',
      lockDate: null,
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <SectionDraftContext value={report}>
          <LeagueLockSection group={group('esp.1', { poolFormat: 'MATCH_DAY' })} />
        </SectionDraftContext>
      </QueryClientProvider>,
    );
    const margin = await screen.findByLabelText(/^Margen antes/);
    expect(report).not.toHaveBeenLastCalledWith('lock', true);
    fireEvent.change(margin, { target: { value: '7' } });
    expect(report).toHaveBeenLastCalledWith('lock', true);
    api.fetchCustomLockState.mockResolvedValue({
      ...LOCK_STATE,
      mode: 'PER_MATCH',
      offsetMinutes: 7 * 60,
      lockDate: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    await waitFor(() => expect(report).toHaveBeenLastCalledWith('lock', false));
  });
});
