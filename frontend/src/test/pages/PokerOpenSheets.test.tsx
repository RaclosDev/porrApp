import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Toaster } from 'react-hot-toast';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PokerLive from '../../components/poker/PokerLive';
import { defaultSettings } from '../../components/poker/pokerFormat';
import PokerLeague from '../../pages/PokerLeague';
import { ApiError } from '../../services/apiError';
import type { PokerLeagueData, PokerSession } from '../../services/endpoints/poker';
import { request } from '../../services/http';
import { confirmAction } from '../../utils/confirmAction';
import { historySettled } from '../historySettled';
import { setValue } from '../selectMenu';

vi.mock('../../services/http', () => ({ request: vi.fn() }));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn().mockResolvedValue(true) }));
const api = vi.mocked(request);

const names = ['Ana', 'Luis', 'Paz', 'Eva'];
const settings = {
  ...defaultSettings,
  buyInCents: 1000,
  startingChips: 10000,
  prizeShares: [70, 30],
  prizesByEntries: null,
  prizeAmounts: null,
  rebuy: { costCents: 1000, chips: 10000, limit: 3, throughLevel: 1 },
};
const base: PokerSession = {
  id: 13,
  revision: 2,
  date: '2026-11-14',
  settings,
  startedAt: 1,
  closedAt: 2,
  entries: names.map((name, i) => ({ playerId: i + 1, name, rebuys: 0, addOns: 0 })),
  eliminations: [4, 3, 2],
  clock: null,
  potCents: 4000,
  prizes: [2800, 1200],
  results: names.map((name, i) => ({
    playerId: i + 1,
    name,
    rebuys: 0,
    addOns: 0,
    place: i + 1,
    paidCents: 1000,
    prizeCents: [2800, 1200, 0, 0][i],
    points: 4 - i,
  })),
};
const league: PokerLeagueData = {
  id: 8,
  name: 'Sábados',
  joinCode: 'P0KER8',
  owner: true,
  admin: true,
  editor: true,
  myPlayerId: 1,
  players: names.map((name, i) => ({ id: i + 1, name, guest: i > 0 })),
  current: null,
  upcoming: [],
  serverNow: 1_000,
};

beforeEach(async () => {
  await historySettled();
  // Lo elegido en la prueba anterior (torneo, pestaña) se guarda en esta entrada.
  window.history.replaceState(null, '');
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => vi.clearAllMocks());

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const set = (label: string, value: string) => setValue(screen.getByLabelText(label), value);
const CLASH = 'Otra persona ha cambiado el torneo. Revisa y guarda de nuevo.';

/** El histórico tal como lo tiene el servidor; `puts` son las correcciones que le llegan. */
function serveHistory(closed: PokerSession[]) {
  const server = { closed, puts: [] as { id: number; json: Record<string, unknown> }[] };
  api.mockImplementation(async (path: string, options?: { method?: string; json?: unknown }) => {
    if (options?.method === 'PUT') {
      const id = Number(path.split('/').pop());
      const json = options.json as Record<string, unknown>;
      server.puts.push({ id, json });
      const target = server.closed.find((item) => item.id === id);
      if (!target) throw new ApiError(404, 'Torneo no encontrado');
      if (target.revision !== json.revision) throw new ApiError(409, 'El torneo ha cambiado.');
      return server.closed;
    }
    return path.endsWith('/history') ? server.closed : league;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PokerLeague leagueId="8" view="history" />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const change = async (next: PokerSession[], live = true) => {
    server.closed = next;
    if (!live) return;
    await act(async () => {
      await client.invalidateQueries();
      await new Promise((done) => setTimeout(done, 20));
    });
  };
  return { server, change };
}

const newer = { ...base, id: 14, revision: 0, date: '2026-11-21' };

it('si otra persona cierra un torneo posterior, «Editar» sigue en el que se abrió', async () => {
  const { server, change } = serveHistory([base]);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
  set('Premio de Ana', '20');
  await change([newer, base]);
  expect(screen.getByLabelText('Premio de Ana')).toHaveValue('20');
  press('Guardar cambios');
  await waitFor(() => expect(server.puts).toHaveLength(1));
  expect(server.puts[0]).toMatchObject({ id: 13, json: { revision: 2 } });
});

it.each([true, false])(
  'si borran o reabren el torneo que se corrige, la hoja se cierra y lo dice (en directo: %s)',
  async (live) => {
    const { server, change } = serveHistory([newer, base]);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    await change([base], live);
    if (!live) press('Guardar cambios');
    expect(await screen.findByText('Ese torneo ya no está en el histórico')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(server.puts.every(({ id }) => id === 14)).toBe(true);
  },
);

it.each([true, false])(
  'dos corrigen el mismo torneo cerrado: avisa, junta los dos cambios y deja guardar (en directo: %s)',
  async (live) => {
    const { server, change } = serveHistory([base]);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    set('Premio de Ana', '20');
    press('Subir a Paz');
    const [ana, luis, paz, eva] = base.results;
    const theirs = {
      ...base,
      revision: 3,
      settings: { ...settings, buyInCents: 2000 },
      results: [ana, luis, { ...paz, rebuys: 2 }, { ...eva, prizeCents: 500 }],
    };
    await change([theirs], live);
    press('Guardar cambios');
    expect(await screen.findByText(CLASH)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Entrada (€)')).toHaveValue('20'));
    const sent = server.puts.length;
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled(),
    );
    press('Guardar cambios');
    await waitFor(() => expect(server.puts).toHaveLength(sent + 1));
    expect(server.puts.at(-1)?.json).toMatchObject({
      revision: 3,
      buyInCents: 2000,
      standings: [
        { playerId: 1, prizeCents: 2000 },
        { playerId: 3, rebuys: 2, prizeCents: 1200 },
        { playerId: 2, rebuys: 0, prizeCents: 0 },
        { playerId: 4, prizeCents: 500 },
      ],
    });
  },
);

const playing: PokerSession = { ...base, closedAt: null, eliminations: [4], results: [] };

function renderLive(first: PokerSession) {
  const onCommand = vi.fn().mockResolvedValue(true);
  const ui = (session: PokerSession) => (
    <MemoryRouter>
      <PokerLive
        session={session}
        owner
        busy={false}
        serverNow={1_000}
        receivedAt={Date.now()}
        onCommand={onCommand}
      />
      <Toaster />
    </MemoryRouter>
  );
  const view = render(ui(first));
  return { onCommand, update: (session: PokerSession) => view.rerender(ui(session)) };
}
const clock = { level: 0, endsAt: null, remainingMs: 60_000 };
const MOVED = 'La mesa ha cambiado: revisa el reparto';

it('si cae alguien con el reparto del pacto abierto, la hoja se cierra y lo dice', async () => {
  const { update } = renderLive({ ...playing, clock });
  press('Finalizar torneo');
  press('Revisar premios y finalizar');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  update({ ...playing, clock, revision: 3, eliminations: [4, 3] });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText(MOVED)).toBeInTheDocument();
  press('Revisar premios y finalizar');
  update({ ...playing, clock, revision: 4, eliminations: [4, 3, 2] });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: /cerrar torneo/i })).toBeInTheDocument();
});

const won = { ...playing, eliminations: [4, 3, 2] };
const more = { ...won, revision: 3, potCents: 5000, prizes: [3500, 1500] };

it('si cambia el orden de los eliminados con el cierre abierto, no se guarda el reparto de antes', () => {
  const { update } = renderLive(won);
  press('Cerrar torneo');
  update({ ...won, revision: 3, eliminations: [4, 2, 3] });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('si cambia el bote, los premios sin tocar se vuelven a sugerir', () => {
  const { update } = renderLive(won);
  press('Cerrar torneo');
  expect(screen.getByLabelText('Dinero para 1.º Ana')).toHaveValue('28');
  set('Puntos para 1.º Ana', '9');
  update(more);
  expect(screen.getByLabelText('Dinero para 1.º Ana')).toHaveValue('35');
  expect(screen.getByLabelText('Dinero para 2.º Luis')).toHaveValue('15');
  expect(screen.getByLabelText('Puntos para 1.º Ana')).toHaveValue('9');
});

it('si cambia el bote con los premios tocados a mano, se quedan y el resto sobra', async () => {
  const { update, onCommand } = renderLive(won);
  press('Cerrar torneo');
  set('Dinero para 1.º Ana', '20');
  update(more);
  expect(screen.getByLabelText('Dinero para 1.º Ana')).toHaveValue('20');
  expect(screen.getByLabelText('Dinero para 2.º Luis')).toHaveValue('12');
  expect(document.querySelector('.poker-payout-leftover')).toHaveTextContent(/Sobran.*18/);
  press('Cerrar y guardar');
  await waitFor(() => expect(onCommand).toHaveBeenCalled());
  const [, , { payouts }] = onCommand.mock.calls[0];
  expect(payouts.map((row: { prizeCents: number }) => row.prizeCents)).toEqual([2000, 1200, 0, 0]);
});

it('si otra persona cambia el reparto mientras lo cambio, enseña los dos y solo lo pisa si se confirma', async () => {
  const { update, onCommand } = renderLive({ ...playing, clock });
  press('Cambiar reparto');
  update({
    ...playing,
    clock,
    revision: 3,
    prizes: [2400, 1600],
    settings: { ...settings, prizeShares: [60, 40] },
  });
  vi.mocked(confirmAction).mockResolvedValueOnce(false);
  press('Guardar reparto');
  await act(async () => {});
  const asked = vi.mocked(confirmAction).mock.lastCall?.[0].details?.join(' ').replace(/\s/g, ' ');
  expect(asked).toContain('El suyo: 1.º 24,00 € · 2.º 16,00 €');
  expect(asked).toContain('El tuyo: 1.º 28,00 € · 2.º 12,00 €');
  expect(onCommand).not.toHaveBeenCalled();
  // Volver a pulsar pregunta otra vez: sin un sí no se borra lo de la otra persona.
  vi.mocked(confirmAction).mockResolvedValueOnce(false);
  press('Guardar reparto');
  await act(async () => {});
  expect(onCommand).not.toHaveBeenCalled();
  press('Guardar reparto');
  await waitFor(() =>
    expect(onCommand).toHaveBeenCalledWith('SET_PRIZES', undefined, { prizeShares: [70, 30] }),
  );
});

it('si al quitar a alguien quedan más premios que jugadores, la mesa lo dice', () => {
  const { update } = renderLive({ ...playing, clock });
  expect(screen.queryByText(/premios para/)).toBeNull();
  update({ ...playing, clock, prizes: [2500, 1000, 300, 150, 50] });
  expect(screen.getByRole('alert')).toHaveTextContent('Hay 5 premios para 4 jugadores.');
});

it('las reglas a medio escribir siguen al volver de otra pestaña del modo edición', async () => {
  const live = { ...playing, clock };
  api.mockImplementation(async (path: string) =>
    path.endsWith('/history') ? [] : { ...league, current: live, upcoming: [live] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PokerLeague leagueId="8" view="table" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Editar el torneo' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Reglas' }));
  set('Entrada (€)', '33');
  fireEvent.click(screen.getByRole('tab', { name: 'Jugadores' }));
  expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Reglas' }));
  expect(screen.getByLabelText('Entrada (€)')).toHaveValue('33');
});
