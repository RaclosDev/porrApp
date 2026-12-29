import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PokerHistory } from '../../components/poker/PokerHistory';
import PokerLeague from '../../pages/PokerLeague';
import { confirmAction } from '../../utils/confirmAction';
import type { PokerLeagueData, PokerSession, PokerSettings } from '../../services/endpoints/poker';
import { request } from '../../services/http';
import { historySettled } from '../historySettled';
import { setValue } from '../selectMenu';

vi.mock('../../services/http', () => ({ request: vi.fn() }));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));
const api = vi.mocked(request);

const settings: PokerSettings = {
  buyInCents: 1000,
  startingChips: 10000,
  rebuy: { costCents: 1000, chips: 10000, limit: 1, throughLevel: 1 },
  addOn: { costCents: 1000, chips: 10000, limit: 1, throughLevel: 1 },
  prizeShares: [70, 30],
  levels: [
    { small: 25, big: 50, ante: 0, minutes: 15 },
    { small: 50, big: 100, ante: 0, minutes: 15 },
    { small: 100, big: 200, ante: 0, minutes: 15 },
  ],
};
const session: PokerSession = {
  id: 13,
  revision: 5,
  date: '2026-12-18',
  settings,
  startedAt: 1,
  closedAt: null,
  entries: [
    { playerId: 1, name: 'Ana', rebuys: 1, addOns: 0 },
    { playerId: 2, name: 'Luis', rebuys: 0, addOns: 0 },
  ],
  eliminations: [],
  clock: { level: 1, endsAt: 901_000, remainingMs: 900_000 },
  potCents: 3000,
  prizes: [2100, 900],
  results: [],
};
const league: PokerLeagueData = {
  id: 8,
  name: 'Viernes',
  joinCode: 'P0KER8',
  owner: true,
  admin: true,
  editor: true,
  myPlayerId: 1,
  players: [
    { id: 1, name: 'Ana', guest: false },
    { id: 2, name: 'Luis', guest: true },
    { id: 3, name: 'Lauri', guest: false },
  ],
  current: session,
  serverNow: 1_000,
};

beforeEach(async () => {
  await historySettled();
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => vi.resetAllMocks());

function renderLeague() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PokerLeague leagueId="8" view="table" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

async function openEditor(data: PokerLeagueData = league) {
  api.mockImplementation(async (path: string) =>
    path === '/poker/8/history' ? ([] as never) : data,
  );
  renderLeague();
  fireEvent.click(await screen.findByRole('button', { name: 'Editar el torneo' }));
}

it('abre el modo edición con el aviso y sus cuatro pestañas', async () => {
  await openEditor();
  expect(
    await screen.findByText('Modo edición: los cambios no respetan cortes ni límites'),
  ).toBeInTheDocument();
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
    'Jugadores',
    'Reloj',
    'Reglas',
    'Cambios',
  ]);
  // Las reglas son el formulario de siempre, sin duplicarlo.
  fireEvent.click(screen.getByRole('tab', { name: 'Reglas' }));
  expect(screen.getAllByRole('button', { name: 'Guardar cambios' })).toHaveLength(1);
});

it('las pestañas de edición se recorren con las flechas', async () => {
  await openEditor();
  const players = await screen.findByRole('tab', { name: 'Jugadores' });
  players.focus();
  fireEvent.keyDown(players, { key: 'ArrowRight' });
  const clock = screen.getByRole('tab', { name: 'Reloj' });
  expect(clock).toHaveFocus();
  expect(clock).toHaveAttribute('aria-selected', 'true');
});

it('fija recompras y add-ons al momento, sin mirar el corte ni el límite', async () => {
  await openEditor();
  await screen.findByRole('tab', { name: 'Jugadores' });
  click('Una recompra más a Ana');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
      method: 'POST',
      json: { action: 'SET_EXTRAS', revision: 5, playerId: 1, rebuys: 2, addOns: 0 },
    }),
  );
  click('Un add-on más a Luis');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
      method: 'POST',
      json: { action: 'SET_EXTRAS', revision: 5, playerId: 2, rebuys: 0, addOns: 1 },
    }),
  );
});

it('cambia a un jugador por otro de la liga o por un invitado nuevo', async () => {
  await openEditor();
  fireEvent.click(await screen.findByRole('button', { name: 'Cambiar a Luis por otro jugador' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Poner a Lauri en lugar de Luis' }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
      method: 'POST',
      json: { action: 'SWAP_PLAYER', revision: 5, playerId: 2, newPlayerId: 3 },
    }),
  );
});

it('tras cambiar a un jugador, el foco vuelve a su sitio con quien ha entrado', async () => {
  let data = league;
  api.mockImplementation(async (path: string, options?: { method?: string }) => {
    if (path.endsWith('/history')) return [];
    if (options?.method === 'POST') {
      const swapped = {
        ...session,
        revision: 6,
        entries: [session.entries[0], { ...session.entries[1], playerId: 3, name: 'Lauri' }],
      };
      data = { ...league, current: swapped };
    }
    return data;
  });
  renderLeague();
  fireEvent.click(await screen.findByRole('button', { name: 'Editar el torneo' }));
  const opener = await screen.findByRole('button', { name: 'Cambiar a Luis por otro jugador' });
  opener.focus();
  fireEvent.click(opener);
  fireEvent.click(await screen.findByRole('button', { name: 'Poner a Lauri en lugar de Luis' }));
  const next = await screen.findByRole('button', { name: 'Cambiar a Lauri por otro jugador' });
  await waitFor(() => expect(next).toHaveFocus());
});

it('va a otro nivel y fija el tiempo restante desde la pestaña Reloj', async () => {
  await openEditor();
  fireEvent.click(await screen.findByRole('tab', { name: 'Reloj' }));
  click('Nivel anterior');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
      method: 'POST',
      json: { action: 'SET_CLOCK', revision: 5, level: 0, remainingMs: 900_000 },
    }),
  );
  // El reloj no puede pasar de lo que dura el nivel: se dice, en vez de dejarlo en 15:00 sin avisar.
  setValue(screen.getByLabelText('Minutos'), '200');
  expect(screen.getByRole('alert')).toHaveTextContent('Este nivel dura 15 min como máximo.');
  expect(screen.getByRole('button', { name: 'Fijar tiempo' })).toBeDisabled();
  setValue(screen.getByLabelText('Minutos'), '4');
  setValue(screen.getByLabelText('Segundos'), '30');
  click('Fijar tiempo');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
      method: 'POST',
      json: { action: 'SET_CLOCK', revision: 5, level: 1, remainingMs: 270_000 },
    }),
  );
});

it('guardar las reglas en juego no mete descansos: el reloj sigue en su nivel', async () => {
  // Recompras hasta el nivel 1, sin descanso detrás, y la mesa en el 2.
  await openEditor();
  fireEvent.click(await screen.findByRole('tab', { name: 'Reglas' }));
  click('Guardar cambios');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      '/poker/8/sessions/13',
      expect.objectContaining({
        method: 'PUT',
        json: expect.objectContaining({
          settings: expect.objectContaining({ levels: settings.levels }),
        }),
      }),
    ),
  );
});

it('quien no es editor no ve el modo edición', async () => {
  await openEditor({ ...league, editor: false, admin: false });
  expect(
    await screen.findByRole('heading', { name: /Editar torneo en juego/ }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Reloj' })).toBeNull();
});

const fallen: PokerLeagueData = {
  ...league,
  current: {
    ...session,
    entries: [
      { playerId: 1, name: 'Ana', rebuys: 1, addOns: 0 },
      { playerId: 2, name: 'Luis', rebuys: 0, addOns: 0 },
      { playerId: 3, name: 'Paz', rebuys: 0, addOns: 0 },
      { playerId: 4, name: 'Bea', rebuys: 0, addOns: 0 },
    ],
    eliminations: [3, 4],
    edits: [
      {
        at: Date.UTC(2026, 11, 18, 22, 10),
        by: 'Raclos',
        text: 'dejó a Ana con 2 recompras y 0 add-ons',
      },
    ],
  },
};

it('reordena los eliminados y devuelve a uno a la mesa', async () => {
  await openEditor(fallen);
  click('Bajar a Paz (cae después)');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
      method: 'POST',
      json: { action: 'SET_ELIMINATIONS', revision: 5, playerId: undefined, order: [4, 3] },
    }),
  );
  click('Devolver a Bea a la mesa');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
      method: 'POST',
      json: { action: 'SET_ELIMINATIONS', revision: 5, playerId: undefined, order: [3] },
    }),
  );
});

it('enseña el registro de cambios en su pestaña y a toda la liga en la mesa', async () => {
  await openEditor(fallen);
  fireEvent.click(await screen.findByRole('tab', { name: 'Cambios' }));
  expect(screen.getByText('dejó a Ana con 2 recompras y 0 add-ons')).toBeInTheDocument();
  expect(screen.getByText('Raclos')).toBeInTheDocument();
  click('Terminar edición');
  expect(await screen.findByRole('timer')).toBeInTheDocument();
});

it('un miembro ve el registro en la mesa sin entrar al modo edición', async () => {
  api.mockImplementation(async (path: string) =>
    path === '/poker/8/history'
      ? ([] as never)
      : { ...fallen, owner: false, admin: false, editor: false },
  );
  renderLeague();
  fireEvent.click(await screen.findByText(/Cambios del organizador · 1/));
  expect(await screen.findByText('dejó a Ana con 2 recompras y 0 add-ons')).toBeInTheDocument();
});

it('deja reabrir solo el torneo marcado como reabrible', async () => {
  vi.mocked(confirmAction).mockResolvedValue(true);
  const closed: PokerSession = {
    ...session,
    closedAt: 5_000,
    results: [
      {
        playerId: 1,
        name: 'Ana',
        place: 1,
        paidCents: 2000,
        prizeCents: 3000,
        rebuys: 1,
        addOns: 0,
        finalChips: null,
        points: 5,
      },
      {
        playerId: 2,
        name: 'Luis',
        place: 2,
        paidCents: 1000,
        prizeCents: 0,
        rebuys: 0,
        addOns: 0,
        finalChips: null,
        points: 0,
      },
    ],
  };
  const onReopen = vi.fn().mockResolvedValue(true);
  const { rerender } = render(
    <PokerHistory sessions={[closed]} reopenId={null} onReopen={onReopen} />,
  );
  expect(screen.queryByRole('button', { name: /Reabrir torneo/ })).toBeNull();
  rerender(<PokerHistory sessions={[closed]} reopenId={closed.id} onReopen={onReopen} />);
  click('Reabrir torneo');
  await waitFor(() => expect(onReopen).toHaveBeenCalledWith(closed));
});

it('al cambiar los porcentajes en las reglas dejan de mandar las cantidades fijas', async () => {
  const fixed = {
    ...league.current!,
    settings: { ...league.current!.settings, prizesByEntries: null, prizeAmounts: [1500] },
  };
  await openEditor({ ...league, current: fixed, upcoming: [fixed] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Reglas' }));
  click('Siguiente');
  click('Siguiente');
  expect(screen.getByText(/Ahora, cantidades fijas: 15,00/)).toBeInTheDocument();
  setValue(screen.getByLabelText('Puesto 1 (%)'), '60');
  setValue(screen.getByLabelText('Puesto 2 (%)'), '40');
  expect(screen.queryByText(/cantidades fijas/)).toBeNull();
  click('Guardar cambios');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      '/poker/8/sessions/13',
      expect.objectContaining({
        json: expect.objectContaining({
          settings: expect.objectContaining({ prizeShares: [60, 40], prizeAmounts: null }),
        }),
      }),
    ),
  );
});

it('sin recompras ni add-ons en el torneo, no ofrece sumarlos', async () => {
  const none = {
    ...league.current!,
    entries: league.current!.entries.map((entry) => ({ ...entry, rebuys: 0, addOns: 0 })),
    settings: { ...league.current!.settings, rebuy: null, addOn: null },
  };
  await openEditor({ ...league, current: none, upcoming: [none] });
  await screen.findByRole('tab', { name: 'Jugadores' });
  expect(screen.queryByRole('button', { name: /Una recompra más/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Un add-on más/ })).toBeNull();
});

it('«Deshacer» al quitar a alguien recupera las cantidades fijas que habían dejado de caber', async () => {
  const toast = (await import('react-hot-toast')).default;
  const shown = vi.spyOn(toast, 'success').mockReturnValue('aviso');
  const table = league.current!;
  const luis = table.entries.find((entry) => entry.name === 'Luis')!;
  const fixed = {
    ...table,
    entries: table.entries.map((entry) =>
      entry === luis ? { ...luis, rebuys: 0, addOns: 0 } : entry,
    ),
    settings: { ...table.settings, prizeAmounts: [2500] },
  };
  const without = { ...fixed, settings: { ...table.settings, prizeAmounts: null } };
  const as = (current: typeof without | typeof fixed) => ({
    ...league,
    current,
    upcoming: [current],
  });
  await openEditor(as(fixed));
  api.mockImplementation(async (path: string, options?: { method?: string }) =>
    path.endsWith('/history')
      ? ([] as never)
      : options?.method === 'PUT'
        ? as({
            ...without,
            entries: fixed.entries.filter((entry) => entry.playerId !== luis.playerId),
          })
        : as(fixed),
  );
  click('Quitar a Luis de la mesa');
  await waitFor(() => expect(shown).toHaveBeenCalled());
  api.mockImplementation(async (path: string, options?: { method?: string }) =>
    path.endsWith('/history') ? ([] as never) : as(options?.method === 'PUT' ? without : fixed),
  );
  const notice = shown.mock.calls[0][0] as (t: { id: string }) => ReactElement;
  render(notice({ id: 'aviso' }));
  click('Deshacer');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
      method: 'POST',
      json: expect.objectContaining({ action: 'SET_PRIZES', prizeAmounts: [2500] }),
    }),
  );
});

it('con las reglas a medias, salir desde otra pestaña pregunta; sin cambios, no', async () => {
  await openEditor();
  const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
  const entry = (value: string) => setValue(screen.getByLabelText('Entrada (€)'), value);
  const reload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  tab('Reglas');
  entry('15');
  tab('Jugadores');
  expect(reload()).toBe(true);
  vi.mocked(confirmAction).mockResolvedValueOnce(false);
  click('Terminar edición');
  await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
  tab('Reglas');
  expect(screen.getByLabelText('Entrada (€)')).toHaveValue('15');
  // Devuelto a como estaba, ya no hay nada que perder: sale al primer toque.
  entry('10');
  tab('Reloj');
  expect(reload()).toBe(false);
  click('Terminar edición');
  expect(await screen.findByRole('timer')).toBeInTheDocument();
  expect(confirmAction).toHaveBeenCalledOnce();
});
