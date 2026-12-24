import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CopyPredictions from '../../../components/matchday/CopyPredictions';
import * as api from '../../../services/api';
import type { CopyTarget, Group } from '../../../types/api';
import { group } from '../../context/fixtures';

vi.mock('../../../services/api', () => ({
  fetchMyGroups: vi.fn(),
  fetchCopyTargets: vi.fn(),
  copyMatchdayPredictions: vi.fn(),
}));

const league = (id: number, extra: Partial<Group> = {}) =>
  group({ id, name: `Liga ${id}`, competitionId: 2, poolFormat: 'MATCH_DAY', ...extra });
const target = (leagueId: number, count = 7): CopyTarget => ({
  leagueId,
  leagueName: `Liga ${leagueId}`,
  count,
});

function show(groups: Group[], targets: CopyTarget[]) {
  vi.mocked(api.fetchMyGroups).mockResolvedValue(groups);
  vi.mocked(api.fetchCopyTargets).mockResolvedValue(targets);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CopyPredictions groupId="1" round="Jornada 2" user="7" />
    </QueryClientProvider>,
  );
}

describe('copiar la jornada a otra liga', () => {
  beforeEach(() => vi.clearAllMocks());

  it('con una liga posible la nombra, copia y deja de ofrecerlo', async () => {
    vi.mocked(api.copyMatchdayPredictions).mockResolvedValue({
      success: true,
      saved: 7,
      message: '',
    });
    show([league(1), league(2)], [target(2)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar a Liga 2' }));
    // El botón ya no está: el foco pasa al resultado, que además se anuncia.
    const result = await screen.findByText('✓ 7 predicciones copiadas en Liga 2');
    expect(result).toHaveAttribute('role', 'status');
    expect(result).toHaveFocus();
    expect(api.copyMatchdayPredictions).toHaveBeenCalledWith('1', 2, 'Jornada 2');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('un doble toque copia una sola vez', async () => {
    vi.mocked(api.copyMatchdayPredictions).mockResolvedValue({
      success: true,
      saved: 7,
      message: '',
    });
    show([league(1), league(2)], [target(2)]);
    const button = await screen.findByRole('button', { name: 'Copiar a Liga 2' });
    // Los dos toques antes de que se repinte el botón.
    act(() => {
      button.click();
      button.click();
    });
    await screen.findByText('✓ 7 predicciones copiadas en Liga 2');
    expect(api.copyMatchdayPredictions).toHaveBeenCalledTimes(1);
  });

  it('si la otra liga se completó mientras tanto, no presume de haber copiado', async () => {
    vi.mocked(api.copyMatchdayPredictions).mockResolvedValue({
      success: true,
      saved: 0,
      message: '',
    });
    show([league(1), league(2)], [target(2)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar a Liga 2' }));
    expect(await screen.findByText('No faltaba nada en Liga 2')).toBeInTheDocument();
  });

  it('con varias, se elige cuál', async () => {
    show([league(1), league(2), league(3)], [target(2), target(3)]);
    const open = await screen.findByRole('button', { name: 'Copiar a otra liga' });
    expect(screen.queryByRole('button', { name: 'Liga 3' })).toBeNull();
    fireEvent.click(open);
    expect(open).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Liga 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Liga 3' })).toBeInTheDocument();
  });

  it('si falla lo dice y se puede repetir', async () => {
    vi.mocked(api.copyMatchdayPredictions).mockRejectedValue(new Error('Sin conexión'));
    show([league(1), league(2)], [target(2)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar a Liga 2' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión');
    fireEvent.click(screen.getByRole('button', { name: 'Copiar a Liga 2' }));
    await waitFor(() => expect(api.copyMatchdayPredictions).toHaveBeenCalledTimes(2));
  });

  it('no pregunta al servidor si ninguna otra liga comparte partidos', async () => {
    show(
      [
        league(1),
        league(2, { competitionId: 5 }),
        league(3, { poolFormat: 'SURVIVOR' }),
        league(4, { isLocked: true }),
      ],
      [],
    );
    await waitFor(() => expect(api.fetchMyGroups).toHaveBeenCalled());
    await Promise.resolve();
    expect(api.fetchCopyTargets).not.toHaveBeenCalled();
  });

  it('también vale una liga que junta varias competiciones', async () => {
    const competitions = [2, 9].map((id) => ({ id, name: `C${id}`, externalId: null }));
    show([league(1), league(2, { competitionId: 9, competitions })], [target(2, 1)]);
    expect(await screen.findByRole('button', { name: 'Copiar a Liga 2' })).toBeInTheDocument();
  });
});
