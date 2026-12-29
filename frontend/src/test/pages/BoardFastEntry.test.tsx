import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import toast from 'react-hot-toast';
import { beforeEach, expect, it, vi } from 'vitest';
import BoardLeaguePage from '../../pages/BoardLeaguePage';
import BoardMatchPage from '../../pages/BoardMatchPage';
import { ApiError } from '../../services/apiError';
import type {
  BoardLeague,
  BoardMatch,
  BoardRules,
  BoardSheet,
  BoardValue,
} from '../../services/endpoints/board';
import { request } from '../../services/http';
import { confirmAction } from '../../utils/confirmAction';
import { league, match } from '../boardFixtures';

vi.mock(import('../../services/http'), async (original) => ({
  ...(await original()),
  request: vi.fn(),
}));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn().mockResolvedValue(true) }));
vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn(), remove: vi.fn() },
}));

/** Un servidor lento de mentira: cada escritura espera en la puerta y entra al abrirla. */
let sheet: BoardMatch;
let served: BoardLeague;
let gates: { open: () => void; fail: () => void }[];
let sent: { path: string; body: Record<string, unknown> }[];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(confirmAction).mockResolvedValue(true);
  served = league();
  gates = [];
  sent = [];
  vi.mocked(request).mockImplementation((path, options) => {
    const { method = 'GET', json } = (options ?? {}) as { method?: string; json?: unknown };
    if (method === 'GET') {
      return Promise.resolve(path.startsWith('/board/9/matches/') ? sheet : served);
    }
    const data = json as Record<string, unknown>;
    sent.push({ path, body: data });
    return new Promise((resolve, reject) => {
      gates.push({
        open: () => resolve(save(path, data)),
        fail: () => reject(new ApiError(500, 'Falla el servidor')),
      });
    });
  });
});

function save(path: string, body: Record<string, unknown>) {
  if (path.endsWith('/players')) {
    const player = { id: 50 + served.players.length, name: String(body.name) };
    served = {
      ...served,
      players: [...served.players, { ...player, linked: false, me: false, matches: 0 }],
    };
    return served;
  }
  if (path.endsWith('/entries')) {
    const number = sheet.entries.length + 1;
    const values = (body.values as BoardValue[]).map((value) => ({ ...value }));
    const fallen = values.filter((value) => !value.points).map((value) => value.sideId);
    sheet = {
      ...sheet,
      version: sheet.version + 1,
      entries: [...sheet.entries, { ...sheet.entries[0], id: 900 + number, number, values }],
      state: {
        ...sheet.state,
        sides: sheet.state.sides.map((side) => ({
          ...side,
          eliminated: sheet.rules.mode === 'ELIMINATION' && fallen.includes(side.sideId),
        })),
      },
    } as BoardMatch;
    return sheet;
  }
  return sheet;
}

const empty = (kind: BoardSheet, rules: BoardRules = {}) => {
  const base = match(kind, rules);
  return {
    ...base,
    version: 0,
    entries: [],
    state: {
      ...base.state,
      finished: false,
      sides: base.state.sides.map((side) => ({ ...side, eliminated: false })),
    },
  } as BoardMatch;
};

function show(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/partida" element={<BoardMatchPage leagueId="9" />} />
          <Route path="/liga-juegos" element={<BoardLeaguePage leagueId="9" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
const open = async (index: number) => {
  await waitFor(() => expect(gates.length).toBeGreaterThan(index));
  gates[index].open();
  await settle();
};
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const box = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const names = () => sent.filter(({ path }) => path.endsWith('/players')).map((r) => r.body.name);
const rounds = () => sent.filter(({ path }) => path.endsWith('/entries'));

it('nombres seguidos: el siguiente se escribe mientras viaja el anterior y no se corta', async () => {
  show('/liga-juegos');
  const input = await screen.findByLabelText('Nombre del jugador nuevo');
  type(input, 'Rosa');
  fireEvent.submit(input.closest('form')!);
  expect(input).toHaveValue('');
  type(input, 'Bet');
  await open(0);
  expect(input).toHaveValue('Bet');
  type(input, 'Beto');
  fireEvent.submit(input.closest('form')!);
  type(input, 'Caro');
  expect(button('Añadir')).toBeEnabled();
  fireEvent.submit(input.closest('form')!);
  await open(1);
  await open(2);
  expect(names()).toEqual(['Rosa', 'Beto', 'Caro']);
});

it('un nombre que falla vuelve a la casilla, sin pisar el que se está escribiendo', async () => {
  show('/liga-juegos');
  const input = await screen.findByLabelText('Nombre del jugador nuevo');
  type(input, 'Rosa');
  fireEvent.submit(input.closest('form')!);
  await settle();
  gates[0].fail();
  await waitFor(() => expect(input).toHaveValue('Rosa'));
  fireEvent.submit(input.closest('form')!);
  type(input, 'Beto');
  await waitFor(() => expect(gates).toHaveLength(2));
  gates[1].fail();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Falta Rosa'));
  expect(input).toHaveValue('Beto');
});

it('empezar con un nombre escrito sin «Añadir»: juega; si no se puede añadir, no se empieza', async () => {
  show('/partida');
  const input = await screen.findByLabelText('Nombre de alguien nuevo');
  type(input, 'Sara');
  fireEvent.click(button('Empezar'));
  await settle();
  gates[0].fail();
  await waitFor(() => expect(input).toHaveValue('Sara'));
  expect(sent).toHaveLength(1);

  sheet = empty('ROUND_POINTS');
  await waitFor(() => expect(button('Empezar')).toBeEnabled());
  fireEvent.click(button('Empezar'));
  await open(1);
  await waitFor(() => expect(sent).toHaveLength(3));
  expect(sent[2].path).toMatch(/\/matches$/);
  const sara = served.players.find((player) => player.name === 'Sara')!;
  expect((sent[2].body.sides as number[][]).flat()).toContain(sara.id);
});

it('puntos: la ronda siguiente se escribe y se apunta con la anterior de camino', async () => {
  sheet = empty('ROUND_POINTS');
  show('/partida?m=501');
  type(await screen.findByLabelText('Puntos de Ana'), '10');
  fireEvent.click(button('Apuntar'));
  expect(box('Puntos de Ana')).toHaveValue('');
  type(box('Puntos de Ana'), '20');
  type(box('Puntos de Bea'), '21');
  await open(0);
  expect(box('Puntos de Ana')).toHaveValue('20');
  expect(screen.queryByText(/ya está apuntada/)).not.toBeInTheDocument();
  fireEvent.click(button('Apuntar'));
  type(box('Puntos de Ana'), '30');
  await settle();
  fireEvent.click(button('Apuntar'));
  await open(1);
  await open(2);
  expect(rounds().map(({ body }) => (body.values as BoardValue[])[0].points)).toEqual([10, 20, 30]);
  expect(rounds().map(({ body }) => body.expectedVersion)).toEqual([0, 1, 2]);
  expect((rounds()[1].body.values as BoardValue[])[1].points).toBe(21);
  expect(confirmAction).not.toHaveBeenCalled();
});

it('puntos: si falla, lo escrito vuelve y reintentarlo lleva la misma clave', async () => {
  sheet = empty('ROUND_POINTS');
  show('/partida?m=501');
  type(await screen.findByLabelText('Puntos de Ana'), '10');
  fireEvent.click(button('Apuntar'));
  await settle();
  gates[0].fail();
  await waitFor(() => expect(box('Puntos de Ana')).toHaveValue('10'));
  await waitFor(() => expect(button('Apuntar')).toBeEnabled());
  fireEvent.click(button('Apuntar'));
  await open(1);
  expect(rounds()[1].body.clientRequestId).toBe(rounds()[0].body.clientRequestId);
  expect(box('Puntos de Ana')).toHaveValue('');
});

const tapped = () => document.querySelectorAll<HTMLButtonElement>('.board-winner-btn');

it('rondas de un toque: tres seguidas entran las tres, en orden; dos iguales a la vez, una', async () => {
  sheet = empty('ROUND_WINS');
  show('/partida?m=501');
  await screen.findByText('¿Quién gana esta ronda?');
  for (const side of [0, 1, 1, 2]) fireEvent.click(tapped()[side]);
  for (const index of [0, 1, 2]) await open(index);
  const winners = rounds().map(
    ({ body }) => (body.values as BoardValue[]).find((value) => value.won)?.sideId,
  );
  expect(winners).toEqual([701, 702, 703]);
  expect(sheet.entries).toHaveLength(3);
});

it('si una falla, las que esperaban detrás no se mandan y se dice', async () => {
  sheet = empty('ROUND_WINS');
  show('/partida?m=501');
  await screen.findByText('¿Quién gana esta ronda?');
  fireEvent.click(tapped()[0]);
  fireEvent.click(tapped()[1]);
  await settle();
  gates[0].fail();
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  expect(rounds()).toHaveLength(1);
  await waitFor(() => expect(tapped()[1]).toBeEnabled());
  fireEvent.click(tapped()[1]);
  await open(1);
  expect(sheet.entries).toHaveLength(1);
});

it('orden de caída: quien cae se queda en su sitio y el siguiente toque ya cuenta con él', async () => {
  sheet = empty('ROUND_POINTS', { mode: 'ELIMINATION' });
  show('/partida?m=501');
  await screen.findByText('¿Quién cae?');
  fireEvent.click(tapped()[0]);
  expect(tapped()).toHaveLength(3);
  expect(tapped()[0]).toBeDisabled();
  expect(tapped()[1]).toHaveTextContent('Bea');
  fireEvent.click(tapped()[1]);
  // El último en pie ya no se puede tocar.
  expect(tapped()[2]).toBeDisabled();
  await open(0);
  await open(1);
  expect(
    rounds().map(({ body }) => (body.values as BoardValue[]).map((value) => value.points)),
  ).toEqual([
    [0, 1, 1],
    [0, 0, 1],
  ]);
});
