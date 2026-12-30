import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { openPeople } from '../boardTable';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import toast from 'react-hot-toast';
import { beforeEach, expect, it, vi } from 'vitest';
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
import { useAppStore } from '../../store/useAppStore';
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
let gates: { open: () => void; fail: () => void; lose: () => void }[];
let account = 100;
let sent: { path: string; body: Record<string, unknown> }[];

beforeEach(() => {
  vi.clearAllMocks();
  // Lo que queda pendiente es de cada cuenta: cada prueba, la suya.
  useAppStore.setState({ userId: String(++account) });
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
        // Entra, pero la respuesta no llega.
        lose: () => {
          save(path, data);
          reject(new ApiError(500, 'Falla el servidor'));
        },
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
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Link to="/fuera">Salir</Link>
        <Link to="/partida?m=501">Volver</Link>
        <Routes>
          <Route path="/partida" element={<BoardMatchPage leagueId="9" />} />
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
  show('/partida?nueva=1');
  await screen.findByRole('radio', { name: 'Chinchón' });
  openPeople();
  const input = box('Nombre de alguien nuevo');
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
  show('/partida?nueva=1');
  await screen.findByRole('radio', { name: 'Chinchón' });
  openPeople();
  const input = box('Nombre de alguien nuevo');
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
  // En cuanto la casilla queda libre, vuelve el que falta.
  fireEvent.submit(input.closest('form')!);
  await open(2);
  expect(input).toHaveValue('Rosa');
});

it('la hoja no se cierra sin el nombre que ha fallado, aunque el siguiente sí entre', async () => {
  show('/partida?nueva=1');
  await screen.findByRole('radio', { name: 'Chinchón' });
  openPeople();
  const input = box('Nombre de alguien nuevo');
  type(input, 'Ada');
  fireEvent.submit(input.closest('form')!);
  type(input, 'Eva');
  await settle();
  gates[0].fail();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Falta Ada'));
  fireEvent.click(button(/^Listo/));
  await open(1);
  expect(input).toHaveValue('Ada');
  expect(names()).toEqual(['Ada', 'Eva']);
  expect(sent).toHaveLength(2);
});

it('«Listo» con un nombre escrito sin «Añadir»: juega; si no se puede añadir, no se cierra', async () => {
  show('/partida?nueva=1');
  await screen.findByRole('radio', { name: 'Chinchón' });
  openPeople();
  const input = box('Nombre de alguien nuevo');
  type(input, 'Sara');
  fireEvent.click(button(/^Listo/));
  await settle();
  gates[0].fail();
  await waitFor(() => expect(input).toHaveValue('Sara'));
  expect(sent).toHaveLength(1);

  sheet = empty('ROUND_POINTS');
  fireEvent.click(button(/^Listo/));
  await open(1);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(button('Empezar'));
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
  // Con el dedo fuera de las casillas: con el foco puesto se queda aparte.
  box('Puntos de Ana').blur();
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

it('si una falla, las que esperaban detrás no se mandan y la hoja lo dice, con un solo aviso', async () => {
  sheet = empty('ROUND_WINS');
  show('/partida?m=501');
  await screen.findByText('¿Quién gana esta ronda?');
  fireEvent.click(tapped()[0]);
  fireEvent.click(tapped()[1]);
  await settle();
  gates[0].fail();
  expect(await screen.findByText('Falta la ronda 1: Ana')).toBeInTheDocument();
  expect(await screen.findByText('Falta la ronda 2: Bea')).toBeInTheDocument();
  expect(rounds()).toHaveLength(1);
  expect(toast.error).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(button('Reintentar')).toBeEnabled());
  fireEvent.click(button('Reintentar'));
  await open(1);
  await open(2);
  expect(sheet.entries).toHaveLength(2);
  expect(confirmAction).not.toHaveBeenCalled();
  expect(screen.queryByText(/Falta la/)).not.toBeInTheDocument();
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

const write = (first: number) =>
  ['Ana', 'Bea', 'Carlos'].forEach((name, index) =>
    type(box(`Puntos de ${name}`), `${first + index}`),
  );

it('la ronda que falla con la siguiente a medias queda aparte, y reintentarla no toca lo escrito', async () => {
  sheet = empty('ROUND_POINTS');
  show('/partida?m=501');
  await screen.findByLabelText('Puntos de Ana');
  write(10);
  fireEvent.click(button('Apuntar'));
  write(20);
  await settle();
  gates[0].fail();
  expect(await screen.findByText('Falta la ronda 1: 10 · 11 · 12')).toBeInTheDocument();
  expect(box('Puntos de Ana')).toHaveValue('20');
  fireEvent.click(button('Reintentar'));
  await open(1);
  expect(rounds()[1].body.clientRequestId).toBe(rounds()[0].body.clientRequestId);
  expect(screen.queryByText(/Falta la|ya está apuntada/)).not.toBeInTheDocument();
  expect(box('Puntos de Ana')).toHaveValue('20');
  fireEvent.click(button('Apuntar'));
  await open(2);
  expect(sheet.entries.map((entry) => entry.values[0].points)).toEqual([10, 20]);
  expect(confirmAction).not.toHaveBeenCalled();
});

it('con el foco en una casilla vacía no vuelve sola; apuntar otra igual no la da por guardada', async () => {
  sheet = empty('ROUND_POINTS');
  show('/partida?m=501');
  await screen.findByLabelText('Puntos de Ana');
  write(10);
  fireEvent.click(button('Apuntar'));
  box('Puntos de Ana').focus();
  await settle();
  gates[0].fail();
  await screen.findByText('Falta la ronda 1: 10 · 11 · 12');
  expect(box('Puntos de Ana')).toHaveValue('');
  write(10);
  fireEvent.click(button('Apuntar'));
  await open(1);
  expect(sheet.entries).toHaveLength(1);
  expect(screen.getByText('Falta la ronda 1: 10 · 11 · 12')).toBeInTheDocument();
  // Terminar avisa de que queda una.
  vi.mocked(confirmAction).mockResolvedValue(false);
  fireEvent.click(button('Terminar partida'));
  await waitFor(() =>
    expect(confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Hay una ronda sin apuntar' }),
    ),
  );
  expect(sent).toHaveLength(2);
  // Puede ser la misma, escrita de nuevo: reintentarla pregunta antes de sumarla otra vez.
  fireEvent.click(button('Reintentar'));
  await waitFor(() =>
    expect(confirmAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'La ronda 1 ya está apuntada' }),
    ),
  );
  await settle();
  expect(sent).toHaveLength(2);
  fireEvent.click(button('Descartar'));
  expect(screen.queryByText(/Falta la/)).not.toBeInTheDocument();
});

it('si entró y solo se perdió la respuesta, no falta', async () => {
  sheet = empty('ROUND_POINTS');
  show('/partida?m=501');
  await screen.findByLabelText('Puntos de Ana');
  write(10);
  fireEvent.click(button('Apuntar'));
  write(20);
  await settle();
  gates[0].lose();
  await screen.findByText('Falta la ronda 1: 10 · 11 · 12');
  fireEvent.click(screen.getByText('Salir'));
  fireEvent.click(screen.getByText('Volver'));
  await waitFor(() => expect(document.querySelectorAll('tbody tr')).toHaveLength(1));
  expect(screen.queryByText(/Falta la/)).not.toBeInTheDocument();
});

it('salir con la ronda de camino y volver: ni sigue escrita ni Terminar pregunta por ella', async () => {
  sheet = empty('ROUND_POINTS');
  show('/partida?m=501');
  await screen.findByLabelText('Puntos de Ana');
  write(10);
  fireEvent.click(button('Apuntar'));
  await settle();
  fireEvent.click(screen.getByText('Salir'));
  fireEvent.click(screen.getByText('Volver'));
  expect(await screen.findByLabelText('Puntos de Ana')).toHaveValue('');
  expect(screen.queryByText(/Falta la/)).not.toBeInTheDocument();
  await open(0);
  await waitFor(() => expect(button('Terminar partida')).toBeEnabled());
  expect(box('Puntos de Ana')).toHaveValue('');
  expect(localStorage.getItem(`draft_board_u${account}_g9`)).toBeNull();
  fireEvent.click(button('Terminar partida'));
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(confirmAction).not.toHaveBeenCalled();
});

it('las de camino quedan en el dispositivo hasta que entran, por si se recarga', async () => {
  sheet = empty('ROUND_POINTS');
  show('/partida?m=501');
  await screen.findByLabelText('Puntos de Ana');
  for (const first of [10, 20]) {
    write(first);
    fireEvent.click(button('Apuntar'));
  }
  const kept = () => localStorage.getItem(`draft_board_u${account}_g9`) ?? '';
  const both = kept();
  expect(JSON.parse(both).forms.unsent.value).toHaveLength(2);
  await open(0);
  await open(1);
  expect(kept()).toBe('');
});

it('recargar con dos en fila: salen las que faltan', async () => {
  sheet = empty('ROUND_POINTS');
  const round = (number: number, points: number) => ({
    id: `clave-${number}`,
    number,
    values: [701, 702, 703].map((sideId) => ({ sideId, points, won: false, extras: null })),
  });
  save('/entries', { values: round(1, 10).values });
  localStorage.setItem(
    `draft_board_u${account}_g9`,
    JSON.stringify({
      match: '501',
      sides: '701,702,703',
      forms: { unsent: { value: [round(1, 10), round(2, 20)], base: '', saved: '' } },
    }),
  );
  show('/partida?m=501');
  expect(await screen.findByText('Falta la ronda 2: 20 · 20 · 20')).toBeInTheDocument();
  expect(screen.queryByText(/ronda 1: 10/)).not.toBeInTheDocument();
  fireEvent.click(button('Reintentar'));
  await open(0);
  expect(rounds()[0].body.clientRequestId).toBe('clave-2');
});

it('la que iba detrás de la que llega a la meta: ni «otro» la ha guardado ni se puede reintentar', async () => {
  sheet = empty('ROUND_POINTS', { target: 50 });
  show('/partida?m=501');
  await screen.findByLabelText('Puntos de Ana');
  write(60);
  fireEvent.click(button('Apuntar'));
  write(7);
  await settle();
  fireEvent.click(button('Apuntar'));
  write(1);
  sheet = { ...sheet, state: { ...sheet.state, finished: true } };
  await open(0);
  expect(await screen.findByText('Ya decidida, sin la ronda 2: 7 · 8 · 9')).toBeInTheDocument();
  expect(screen.getByText('La partida ya está decidida: esto no está guardado.')).toBeVisible();
  expect(screen.queryByText(/Otro ya/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
});
