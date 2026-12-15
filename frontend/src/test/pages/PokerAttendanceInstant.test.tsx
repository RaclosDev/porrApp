import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PokerLeague from '../../pages/PokerLeague';
import { withAttendance } from '../../components/poker/pokerOptimistic';
import { ApiError } from '../../services/apiError';
import { request } from '../../services/http';
import { queryKeys } from '../../services/queryKeys';
import type { PokerLeagueData, PokerSession } from '../../services/endpoints/poker';

vi.mock('../../services/http', () => ({ request: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));

const settings = {
  buyInCents: 1000,
  startingChips: 10000,
  rebuy: null,
  addOn: null,
  prizeShares: [70, 30],
  levels: [{ small: 25, big: 50, ante: 0, minutes: 15 }],
};
const luis = { playerId: 2, name: 'Luis', rebuys: 0, addOns: 0 };
const ana = { playerId: 1, name: 'Ana', rebuys: 0, addOns: 0 };
const session = (entries: PokerSession['entries'], overrides: Partial<PokerSession> = {}) =>
  ({
    id: 13,
    revision: 2,
    date: '2026-11-14',
    settings,
    startedAt: null,
    closedAt: null,
    entries,
    eliminations: [],
    clock: null,
    potCents: entries.length * 1000,
    prizes: [],
    results: [],
    ...overrides,
  }) as PokerSession;
const leagueWith = (open: PokerSession): PokerLeagueData => ({
  id: 8,
  name: 'Sábados',
  joinCode: 'P0KER8',
  owner: true,
  admin: true,
  myPlayerId: 1,
  players: [
    { id: 1, name: 'Ana', guest: false },
    { id: 2, name: 'Luis', guest: true },
    { id: 3, name: 'Paz', guest: true },
  ],
  current: open,
  upcoming: [open],
  serverNow: 1_000,
});

/** La puerta que retiene la respuesta del servidor a la asistencia. */
let gate: { resolve: (data: PokerLeagueData) => void; reject: (reason: unknown) => void };
const puts: unknown[] = [];
let client: QueryClient;
let served: PokerLeagueData;

beforeEach(() => {
  vi.clearAllMocks();
  puts.length = 0;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  served = leagueWith(session([luis]));
  vi.mocked(request).mockImplementation(async (_path, options) => {
    const init = options as { method?: string; json?: unknown } | undefined;
    if (init?.method === 'PUT') {
      puts.push(init.json);
      return new Promise((resolve, reject) => {
        gate = { resolve: resolve as typeof gate.resolve, reject };
      });
    }
    return served;
  });
});

async function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/poker/mesa?torneo=13']}>
        <PokerLeague leagueId="8" view="table" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.findByRole('button', { name: 'Apuntarme al torneo' });
}

const accept = (data: PokerLeagueData) => act(async () => gate.resolve(data));
const reject = (status: number, message: string) =>
  act(async () => gate.reject(new ApiError(status, message)));
const confirmed = () => screen.getByText('Confirmados').closest('dl');

describe('apuntarse a un torneo sin empezar', () => {
  it('cambia al momento (botón, confirmados y bote) sin esperar al servidor', async () => {
    const button = await show();
    expect(confirmed()).toHaveTextContent('Confirmados1 / 100');
    await act(async () => void fireEvent.click(button));
    expect(await screen.findByRole('button', { name: 'Desapuntarme' })).toBeInTheDocument();
    expect(confirmed()).toHaveTextContent('Confirmados2 / 100');
    expect(screen.getByRole('status')).toHaveTextContent('Asistencia confirmada');
    expect(puts).toEqual([{ attending: true, playerId: undefined }]);

    await accept(leagueWith(session([luis, ana])));
    expect(screen.getByRole('button', { name: 'Desapuntarme' })).toBeInTheDocument();
    expect(confirmed()).toHaveTextContent('Confirmados2 / 100');
  });

  it.each([
    [500, 'Error del servidor'],
    [409, 'Alguien ha cambiado el torneo a la vez'],
  ])('si el servidor responde %s, vuelve a como estaba y avisa', async (status, message) => {
    const button = await show();
    await act(async () => void fireEvent.click(button));
    await screen.findByRole('button', { name: 'Desapuntarme' });
    await reject(status, message);
    expect(await screen.findByRole('button', { name: 'Apuntarme al torneo' })).toBeEnabled();
    expect(confirmed()).toHaveTextContent('Confirmados1 / 100');
    expect(toast.error).toHaveBeenCalledWith(message);
  });

  it('un doble toque envía una sola petición', async () => {
    const button = await show();
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await act(async () => {});
    expect(puts).toHaveLength(1);
    await accept(leagueWith(session([luis, ana])));
  });

  it('un aviso del servidor a mitad de camino no deshace lo pintado ni duplica a nadie', async () => {
    const button = await show();
    await act(async () => void fireEvent.click(button));
    await screen.findByRole('button', { name: 'Desapuntarme' });
    // El WebSocket invalida la mesa mientras el servidor aún no ha aplicado el cambio.
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.poker('8'), exact: true });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByRole('button', { name: 'Desapuntarme' })).toBeInTheDocument();
    expect(client.getQueryData<PokerLeagueData>(queryKeys.poker('8'))?.current?.entries).toEqual([
      luis,
      ana,
    ]);
    await accept(leagueWith(session([luis, ana])));
    expect(confirmed()).toHaveTextContent('Confirmados2 / 100');
  });

  it('quien organiza marca a otro jugador al momento y, si falla, se desmarca', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Jugadores' }));
    const paz = screen.getByRole('checkbox', { name: 'Paz (invitado)' });
    expect(paz).not.toBeChecked();
    await act(async () => void fireEvent.click(paz));
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Paz (invitado)' })).toBeChecked(),
    );
    expect(puts).toEqual([{ attending: true, playerId: 3 }]);
    await reject(500, 'Error del servidor');
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Paz (invitado)' })).not.toBeChecked(),
    );
    expect(toast.error).toHaveBeenCalledWith('Error del servidor');
  });
});

describe('withAttendance', () => {
  it('con la mesa en juego no adelanta nada: el servidor decide (llegar tarde, salir)', () => {
    const live = leagueWith(session([luis], { startedAt: 5 }));
    expect(withAttendance(13, 1, true)(live)).toEqual(live);
    expect(withAttendance(13, 2, false)(live)).toEqual(live);
  });

  it('es idempotente y solo toca el torneo indicado', () => {
    const other = session([], { id: 14 });
    const base = { ...leagueWith(session([luis])), upcoming: [session([luis]), other] };
    const once = withAttendance(13, 1, true)(base);
    expect(once.upcoming?.[0].entries).toEqual([luis, ana]);
    expect(once.upcoming?.[0].potCents).toBe(2000);
    expect(once.upcoming?.[1]).toBe(other);
    expect(withAttendance(13, 1, true)(once).upcoming?.[0].entries).toEqual([luis, ana]);
    expect(withAttendance(13, 1, false)(once).upcoming?.[0].entries).toEqual([luis]);
  });
});
