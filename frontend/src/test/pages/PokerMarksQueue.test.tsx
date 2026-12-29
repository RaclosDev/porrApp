import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import { beforeEach, expect, it, vi } from 'vitest';
import PokerLeague from '../../pages/PokerLeague';
import { ApiError } from '../../services/apiError';
import { request } from '../../services/http';
import { queryKeys } from '../../services/queryKeys';
import type { PokerLeagueData, PokerSession } from '../../services/endpoints/poker';

vi.mock('../../services/http', () => ({ request: vi.fn() }));
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
    remove: vi.fn(),
  }),
}));

interface Body {
  action: string;
  revision: number;
  playerId: number;
  rebuys?: number;
  addOns?: number;
  seen?: { rebuys: number; addOns: number; out: boolean };
}

const NAMES = ['Ana', 'Luis', 'Paz', 'Bea'];
let table: PokerSession;
let client: QueryClient;
/** Las órdenes que aún no ha contestado el servidor, en el orden en que llegaron. */
let calls: { body: Body; answer: () => void; refuse: (reason: Error) => void }[];
let phone: boolean;

const league = (): PokerLeagueData => ({
  id: 8,
  name: 'Sábados',
  joinCode: 'P0KER8',
  owner: true,
  admin: true,
  editor: true,
  myPlayerId: 1,
  players: NAMES.map((name, index) => ({ id: index + 1, name, guest: index > 0 })),
  current: table,
  upcoming: [table],
  serverNow: 10_000,
});

/** Como el servidor: la marca vale si el jugador sigue como se veía; la corrección, con la última versión. */
function apply({ action, revision, playerId, seen, rebuys, addOns }: Body) {
  const entry = table.entries.find((one) => one.playerId === playerId)!;
  const out = table.eliminations.includes(playerId);
  if (seen) {
    if (seen.rebuys !== entry.rebuys || seen.addOns !== entry.addOns || seen.out !== out)
      throw new ApiError(409, `Alguien acaba de cambiar a ${entry.name}`);
  } else if (revision !== table.revision) {
    throw new ApiError(409, 'El torneo ha cambiado.');
  }
  const next = { ...entry };
  if (action === 'SET_EXTRAS') Object.assign(next, { rebuys, addOns });
  if (action === 'REBUY') next.rebuys++;
  if (action === 'UNDO_REBUY') next.rebuys--;
  if (action === 'ADD_ON') next.addOns++;
  const entries = table.entries.map((one) => (one === entry ? next : one));
  table = {
    ...table,
    revision: table.revision + 1,
    entries,
    eliminations:
      action === 'ELIMINATE' ? [...table.eliminations, playerId] : [...table.eliminations],
    potCents: entries.reduce((sum, one) => sum + 1000 + one.rebuys * 1000 + one.addOns * 500, 0),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  phone = true;
  calls = [];
  table = {
    id: 13,
    revision: 7,
    date: '2026-11-14',
    settings: {
      buyInCents: 1000,
      startingChips: 10000,
      rebuy: { costCents: 1000, chips: 10000, limit: 3, throughLevel: 1 },
      addOn: { costCents: 500, chips: 5000, limit: 1, throughLevel: 1 },
      prizeShares: [100],
      levels: [
        { small: 25, big: 50, ante: 0, minutes: 15 },
        { small: 50, big: 100, ante: 0, minutes: 15 },
      ],
    },
    startedAt: 1,
    closedAt: null,
    entries: NAMES.map((name, index) => ({ playerId: index + 1, name, rebuys: 0, addOns: 0 })),
    eliminations: [],
    clock: { level: 0, endsAt: null, remainingMs: 60_000 },
    potCents: 4000,
    prizes: [4000],
    results: [],
  };
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: phone && query === '(max-width: 768px)',
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  vi.mocked(request).mockImplementation(async (path, options) => {
    const init = options as { method?: string; json?: Body } | undefined;
    if (!init?.method) return path.endsWith('/history') ? [] : league();
    return new Promise((resolve, reject) => {
      calls.push({
        body: init.json!,
        answer: () => {
          try {
            apply(init.json!);
            resolve(league());
          } catch (reason) {
            reject(reason as Error);
          }
        },
        refuse: reject,
      });
    });
  });
});

async function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/poker/mesa']}>
        <PokerLeague leagueId="8" view="table" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'Recompra de Ana' });
}
/** React Query avisa a la pantalla en otro turno. */
const settle = async (change: () => void) => {
  await act(async () => {
    change();
    // Varios turnos y no una espera fija: con la máquina cargada, el aviso se retrasa igual que ella.
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 5));
  });
};
const tap = (name: string) => settle(() => fireEvent.click(screen.getByRole('button', { name })));
const answer = (index: number) => settle(() => calls[index].answer());
const refuse = (index: number, reason: Error) => settle(() => calls[index].refuse(reason));
const sent = () =>
  calls.map(({ body }) => `${body.action} ${NAMES[body.playerId - 1]} v${body.revision}`);
const row = (name: string) =>
  screen.getByText(name, { selector: '.poker-roster-name strong' }).closest('li')!;

it('con la red lenta, las marcas de varios jugadores entran todas, en orden y de una en una', async () => {
  await show();
  await tap('Recompra de Ana');
  await tap('Add-on para Luis');
  await tap('Eliminar a Paz');
  // Se ven ya las tres y ningún botón se apaga, pero solo ha salido la primera.
  expect(row('Ana')).toHaveTextContent('×1');
  expect(row('Luis')).toHaveTextContent('×1');
  expect(row('Paz')).toHaveTextContent('4.º');
  expect(screen.getByRole('button', { name: 'Recompra de Bea' })).toBeEnabled();
  expect(sent()).toEqual(['REBUY Ana v7']);
  await answer(0);
  expect(row('Luis')).toHaveTextContent('×1');
  expect(row('Paz')).toHaveTextContent('4.º');
  await answer(1);
  await answer(2);
  expect(sent()).toEqual(['REBUY Ana v7', 'ADD_ON Luis v8', 'ELIMINATE Paz v9']);
  expect(table.potCents).toBe(5500);
  expect(table.eliminations).toEqual([3]);
  expect(toast.error).not.toHaveBeenCalled();
});

it('el mismo toque repetido cuenta una vez; otro, ya pintado el primero, cuenta', async () => {
  await show();
  const buy = screen.getByRole('button', { name: 'Recompra de Ana' });
  await settle(() => {
    fireEvent.click(buy);
    fireEvent.click(buy);
  });
  await tap('Recompra de Ana');
  await answer(0);
  await answer(1);
  expect(calls.map(({ body }) => body.seen?.rebuys)).toEqual([0, 1]);
  expect(table.entries[0].rebuys).toBe(2);
});

it('si una falla, las que esperaban no se mandan, se quitan de la pantalla y se dice de quién eran', async () => {
  await show();
  await tap('Recompra de Ana');
  await tap('Recompra de Luis');
  await tap('Eliminar a Paz');
  await answer(0);
  await refuse(1, new ApiError(0, 'Sin conexión.'));
  expect(calls).toHaveLength(2);
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Sin conexión. Revisa a Luis y Paz');
  expect(row('Ana')).toHaveTextContent('×1');
  expect(row('Luis')).not.toHaveTextContent('×1');
  expect(row('Paz')).not.toHaveTextContent('4.º');
  // Y la mesa sigue: la siguiente marca sale con la versión buena.
  await tap('Recompra de Luis');
  await answer(2);
  expect(table.entries.map(({ rebuys }) => rebuys)).toEqual([1, 1, 0, 0]);
});

it('un cambio de otro móvil entre medias no se pisa: vale si es otro jugador y se rechaza si es el mismo', async () => {
  await show();
  await tap('Recompra de Ana');
  await tap('Recompra de Luis');
  await tap('Recompra de Paz');
  // Otro móvil apunta a Bea y a Paz mientras las tres esperan, y el aviso trae la mesa.
  const other = { action: 'REBUY', revision: 0, seen: { rebuys: 0, addOns: 0, out: false } };
  apply({ ...other, playerId: 4 });
  apply({ ...other, playerId: 3 });
  await settle(
    () => void client.invalidateQueries({ queryKey: queryKeys.poker('8'), exact: true }),
  );
  expect(row('Bea')).toHaveTextContent('×1');
  expect(row('Luis')).toHaveTextContent('×1');
  await answer(0);
  await answer(1);
  await answer(2);
  expect(table.entries.map(({ rebuys }) => rebuys)).toEqual([1, 1, 1, 1]);
  expect(table.potCents).toBe(8000);
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Alguien acaba de cambiar a Paz');
});

it('una marca hecha mientras se manda otra cosa espera detrás, no se pierde', async () => {
  await show();
  await tap('Siguiente nivel');
  await tap('Recompra de Ana');
  expect(calls).toHaveLength(1);
  await refuse(0, new ApiError(500, 'No se pudo'));
  await answer(1);
  expect(table.entries[0].rebuys).toBe(1);
});

it('los + y − de «Editar el torneo» cuentan todos, cada uno con la versión del anterior', async () => {
  await show();
  await tap('Editar el torneo');
  for (let i = 0; i < 3; i++) await tap('Una recompra más a Ana');
  await tap('Una recompra menos a Ana');
  await tap('Un add-on más a Luis');
  const counter = screen.getByRole('group', { name: 'Recompras de Ana' });
  expect(within(counter).getByRole('status')).toHaveTextContent('2');
  for (let i = 0; i < 5; i++) await answer(i);
  expect(calls.map(({ body }) => [body.revision, body.rebuys, body.addOns])).toEqual([
    [7, 1, 0],
    [8, 2, 0],
    [9, 3, 0],
    [10, 2, 0],
    [11, 0, 1],
  ]);
  expect(table.potCents).toBe(6500);
});

it('un + con la mesa cambiada por otro móvil entre medias se rechaza y no pisa lo suyo', async () => {
  await show();
  await tap('Editar el torneo');
  await tap('Una recompra más a Ana');
  await tap('Una recompra más a Ana');
  await answer(0);
  apply({
    action: 'REBUY',
    revision: 0,
    playerId: 1,
    seen: { rebuys: 1, addOns: 0, out: false },
  });
  apply({ action: 'ADD_ON', revision: 0, playerId: 1, seen: { rebuys: 2, addOns: 0, out: false } });
  await answer(1);
  expect(table.entries[0]).toMatchObject({ rebuys: 2, addOns: 1 });
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('El torneo ha cambiado.');
});

it('el aviso de deshacer sale arriba en el móvil y en la esquina en ancho, y solo hay uno', async () => {
  await show();
  await tap('Recompra de Ana');
  await answer(0);
  expect(vi.mocked(toast.success).mock.lastCall?.[1]).toMatchObject({
    id: 'UNDO_REBUY-1',
    position: 'top-center',
  });
  phone = false;
  await tap('Recompra de Luis');
  await answer(1);
  expect(toast.remove).toHaveBeenCalledWith('UNDO_REBUY-1');
  expect(vi.mocked(toast.success).mock.lastCall?.[1]).toMatchObject({ position: 'bottom-right' });
});
