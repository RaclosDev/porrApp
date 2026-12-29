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
  vi.mocked(request).mockImplementation(async (path, options) => {
    const init = options as { method?: string; json?: unknown } | undefined;
    if (path.endsWith('/history')) return [];
    if (init?.method === 'PUT') {
      puts.push(init.json);
      return new Promise((resolve, reject) => {
        gate = { resolve: resolve as typeof gate.resolve, reject };
      });
    }
    return served;
  });
});

async function show(view: 'home' | 'table' = 'home') {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/?torneo=13']}>
        <PokerLeague leagueId="8" view={view} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.findByRole('button', {
    name: view === 'home' ? 'Apuntarme al torneo' : 'Jugadores',
  });
}

const accept = (data: PokerLeagueData) => act(async () => gate.resolve(data));
const reject = (status: number, message: string) =>
  act(async () => gate.reject(new ApiError(status, message)));
const confirmed = () => screen.getByText('Confirmados').closest('dl');

describe('apuntarse a un torneo sin empezar', () => {
  it('cambia al momento (botón y confirmados) sin esperar al servidor', async () => {
    const button = await show();
    expect(confirmed()).toHaveTextContent('Confirmados1');
    await act(async () => void fireEvent.click(button));
    expect(await screen.findByText('Asistencia confirmada')).toBeInTheDocument();
    expect(confirmed()).toHaveTextContent('Confirmados2');
    expect(puts).toEqual([{ attending: true, playerId: undefined }]);

    await accept(leagueWith(session([luis, ana])));
    expect(screen.getByText('Asistencia confirmada')).toBeInTheDocument();
    expect(confirmed()).toHaveTextContent('Confirmados2');
  });

  it.each([
    [500, 'Error del servidor'],
    [409, 'Alguien ha cambiado el torneo a la vez'],
  ])('si el servidor responde %s, vuelve a como estaba y avisa', async (status, message) => {
    const button = await show();
    await act(async () => void fireEvent.click(button));
    await screen.findByText('Asistencia confirmada');
    await reject(status, message);
    expect(await screen.findByRole('button', { name: 'Apuntarme al torneo' })).toBeEnabled();
    expect(confirmed()).toHaveTextContent('Confirmados1');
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
    await screen.findByText('Asistencia confirmada');
    // El WebSocket invalida la mesa mientras el servidor aún no ha aplicado el cambio.
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.poker('8'), exact: true });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByText('Asistencia confirmada')).toBeInTheDocument();
    expect(client.getQueryData<PokerLeagueData>(queryKeys.poker('8'))?.current?.entries).toEqual([
      luis,
      ana,
    ]);
    await accept(leagueWith(session([luis, ana])));
    expect(confirmed()).toHaveTextContent('Confirmados2');
  });

  it('quien organiza marca a otro jugador al momento y, si falla, se desmarca', async () => {
    fireEvent.click(await show('table'));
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

  const box = (name: string) => screen.getByRole('checkbox', { name });
  const tap = (name: string) => act(async () => void fireEvent.click(box(name)));
  const paz = { playerId: 3, name: 'Paz', rebuys: 0, addOns: 0 };

  it('con la red lenta, los toques seguidos en «Jugadores» entran todos y de uno en uno', async () => {
    fireEvent.click(await show('table'));
    await tap('Ana');
    await tap('Paz (invitado)');
    await tap('Luis (invitado)');
    await waitFor(() => expect(box('Ana')).toBeChecked());
    await waitFor(() => expect(box('Paz (invitado)')).toBeChecked());
    await waitFor(() => expect(box('Luis (invitado)')).not.toBeChecked());
    expect(puts).toEqual([{ attending: true, playerId: 1 }]);
    await accept(leagueWith(session([luis, ana])));
    await waitFor(() => expect(puts).toHaveLength(2));
    // La respuesta de la primera no despinta las que esperan.
    await waitFor(() => expect(box('Paz (invitado)')).toBeChecked());
    await waitFor(() => expect(box('Luis (invitado)')).not.toBeChecked());
    await accept(leagueWith(session([luis, ana, paz])));
    await waitFor(() => expect(puts).toHaveLength(3));
    await accept(leagueWith(session([ana, paz])));
    expect(puts.slice(1)).toEqual([
      { attending: true, playerId: 3 },
      { attending: false, playerId: 2 },
    ]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('con la mesa llena por otro organizador, vuelve a lo del servidor y dice a quién revisar', async () => {
    fireEvent.click(await show('table'));
    await tap('Ana');
    await tap('Paz (invitado)');
    await reject(409, 'El plan Gratis admite hasta 10 jugadores por torneo');
    await waitFor(() => expect(box('Ana')).not.toBeChecked());
    await waitFor(() => expect(box('Paz (invitado)')).not.toBeChecked());
    expect(puts).toHaveLength(1);
    expect(toast.error).toHaveBeenCalledWith(
      'El plan Gratis admite hasta 10 jugadores por torneo. Revisa a Ana y Paz',
    );
  });

  it('las plazas cuentan los toques que aún esperan: llena, no deja marcar a otro', async () => {
    served = { ...served, maxEntries: 2 };
    fireEvent.click(await show('table'));
    await tap('Ana');
    await waitFor(() => expect(box('Paz (invitado)')).toBeDisabled());
    await waitFor(() => expect(box('Luis (invitado)')).toBeEnabled());
  });

  it('a quien le quitan el papel con «Preparar torneo» abierto se le dice', async () => {
    served = { ...served, current: null, upcoming: [] };
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/poker/mesa?nuevo=1']}>
          <PokerLeague leagueId="8" view="table" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Preparar torneo' });
    served = { ...served, owner: false, admin: false };
    await act(async () => void client.invalidateQueries({ queryKey: queryKeys.poker('8') }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Ya no organizas los torneos de esta liga', {
        id: 'Ya no organizas los torneos de esta liga',
      }),
    );
    expect(screen.queryByRole('heading', { name: 'Preparar torneo' })).not.toBeInTheDocument();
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
