import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BoardTable from '../../pages/BoardTable';
import BoardMatchPage from '../../pages/BoardMatchPage';
import BoardLeaguePage from '../../pages/BoardLeaguePage';
import { request } from '../../services/http';
import { ApiError } from '../../services/apiError';
import { queryKeys } from '../../services/queryKeys';
import { useAppStore } from '../../store/useAppStore';
import { confirmAction } from '../../utils/confirmAction';
import { finished, league, match } from '../boardFixtures';
import type { BoardLeague, BoardMatch } from '../../services/endpoints/board';

vi.mock(import('../../services/http'), async (original) => ({
  ...(await original()),
  request: vi.fn(),
}));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn().mockResolvedValue(true) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../components/ActiveLeagueDropdown', () => ({
  default: ({ fallbackName }: { fallbackName: string }) => <h1>{fallbackName}</h1>,
}));

/** El servidor de mentira: lo que sirve para leer y la puerta que retiene las respuestas de los borrados. */
let served: BoardLeague;
let gate: { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
const deletes: string[] = [];

let account = 200;
beforeEach(() => {
  useAppStore.setState({ userId: String(++account) });
  vi.clearAllMocks();
  vi.mocked(confirmAction).mockResolvedValue(true);
  deletes.length = 0;
  served = league({
    players: [...league().players, { id: 14, name: 'Dani', linked: false, me: false, matches: 0 }],
  });
  vi.mocked(request).mockImplementation(async (path, options) => {
    const method = (options as { method?: string } | undefined)?.method ?? 'GET';
    if (method === 'DELETE') {
      deletes.push(path);
      return new Promise((resolve, reject) => {
        gate = { resolve, reject };
      });
    }
    if (path.startsWith('/board/9/matches/')) return match('ROUND_POINTS');
    return served;
  });
});

let client: QueryClient;
function show(path: string) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<BoardTable leagueId="9" />} />
          <Route path="/partida" element={<BoardMatchPage leagueId="9" />} />
          <Route path="/liga-juegos" element={<BoardLeaguePage leagueId="9" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** El servidor acepta el borrado y contesta con la liga que queda. */
const accept = (next: BoardLeague) => act(async () => gate.resolve(next));
/** Un toque; deja pasar lo que se encola al momento (no espera a ningún servidor). */
const tap = (element: HTMLElement) => act(async () => void fireEvent.click(element));
/** Dos toques seguidos, antes de que la pantalla se repinte. */
const doubleTap = async (element: HTMLElement) => {
  act(() => {
    fireEvent.click(element);
    fireEvent.click(element);
  });
  await act(async () => {});
};
const reject = (status: number, message: string) =>
  act(async () => gate.reject(new ApiError(status, message)));

describe('quitar un jugador sin partidas', () => {
  const open = async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Dani' }));
    return screen.getByRole('button', { name: 'Quitar a Dani' });
  };

  it('desaparece al momento, sin esperar al servidor', async () => {
    await tap(await open());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Dani' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('heading', { name: 'Jugadores 3' })).toBeInTheDocument();
    expect(deletes).toEqual(['/board/9/players/14']);
    await accept(league());
    expect(screen.queryByRole('button', { name: 'Dani' })).not.toBeInTheDocument();
  });

  it('si el servidor lo rechaza, vuelve con su ficha abierta y avisa', async () => {
    await tap(await open());
    await reject(409, 'Ese jugador ya ha jugado: júntalo con otro en vez de quitarlo');
    expect(await screen.findByRole('button', { name: 'Dani' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Jugadores 4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quitar a Dani' })).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(
      'Ese jugador ya ha jugado: júntalo con otro en vez de quitarlo',
    );
  });

  it('un doble toque envía una sola petición', async () => {
    await doubleTap(await open());
    expect(deletes).toHaveLength(1);
    await accept(league());
  });

  it('un aviso del servidor a mitad de camino no lo resucita', async () => {
    await tap(await open());
    // El WebSocket invalida la liga mientras el servidor aún no ha aplicado el borrado.
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.tracker('9'), exact: true });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('button', { name: 'Dani' })).not.toBeInTheDocument();
    await accept(league());
    expect(screen.queryByRole('button', { name: 'Dani' })).not.toBeInTheDocument();
  });
});

describe('quitar una quedada', () => {
  const quit = async () => {
    show('/liga-juegos');
    return (await screen.findAllByRole('button', { name: 'Quitar' }))[0];
  };

  it('sale de la lista al momento', async () => {
    await tap(await quit());
    await waitFor(() => expect(screen.queryByText(/Noche de Catan/)).not.toBeInTheDocument());
    expect(deletes).toEqual(['/board/9/nights/2']);
    await accept({ ...league(), upcoming: [] });
  });

  it('con respuestas ya dadas, el diálogo de confirmación sigue ahí y lo optimista empieza al confirmar', async () => {
    let confirm!: (value: boolean) => void;
    vi.mocked(confirmAction).mockReturnValueOnce(new Promise((resolve) => (confirm = resolve)));
    await tap(await quit());
    expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Quitar' }));
    expect(screen.getByText(/Noche de Catan/)).toBeInTheDocument();
    expect(deletes).toHaveLength(0);
    await act(async () => confirm(true));
    await waitFor(() => expect(screen.queryByText(/Noche de Catan/)).not.toBeInTheDocument());
    await accept({ ...league(), upcoming: [] });
  });

  it('si el servidor lo rechaza, vuelve y avisa', async () => {
    await tap(await quit());
    await waitFor(() => expect(screen.queryByText(/Noche de Catan/)).not.toBeInTheDocument());
    await reject(409, 'La quedada ya tiene partidas');
    expect(await screen.findByText(/Noche de Catan/)).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith('La quedada ya tiene partidas');
  });

  it('un doble toque envía una sola petición', async () => {
    await doubleTap(await quit());
    expect(deletes).toHaveLength(1);
    await accept({ ...league(), upcoming: [] });
  });
});

describe('borrar un juego', () => {
  const open = async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Chinchón' }));
    return screen.getByRole('button', { name: 'Borrar juego' });
  };

  it('no finge el resultado: la fila se atenúa con «Eliminando…» hasta que contesta el servidor', async () => {
    await tap(await open());
    const row = (await screen.findByText('Eliminando…')).closest('li');
    expect(row).toHaveClass('is-removing');
    expect(row).toHaveTextContent('Chinchón');
    expect(screen.getByRole('heading', { name: 'Juegos 2' })).toBeInTheDocument();
    await accept({ ...league(), games: league().games.slice(1) });
    await waitFor(() => expect(screen.queryByText('Chinchón')).not.toBeInTheDocument());
    expect(screen.queryByText('Eliminando…')).not.toBeInTheDocument();
  });

  it('si el servidor lo rechaza, la fila vuelve con su editor abierto y avisa', async () => {
    await tap(await open());
    await screen.findByText('Eliminando…');
    await reject(500, 'Error del servidor');
    await waitFor(() => expect(screen.queryByText('Eliminando…')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Borrar juego' })).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith('Error del servidor');
  });

  it('no se envía dos veces: con el borrado en vuelo no queda botón que pulsar', async () => {
    await doubleTap(await open());
    await screen.findByText('Eliminando…');
    expect(deletes).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Borrar juego' })).not.toBeInTheDocument();
    await accept({ ...league(), games: league().games.slice(1) });
  });
});

describe('quitar una partida', () => {
  const open = async () => {
    show('/partida?m=501');
    return screen.findByRole('button', { name: 'Quitar partida' });
  };

  it('vuelve a la Mesa al momento y la partida deja de estar en juego', async () => {
    await tap(await open());
    expect(await screen.findByRole('heading', { name: 'Los viernes' })).toBeInTheDocument();
    expect(deletes).toEqual(['/board/9/matches/501']);
    expect(client.getQueryData<BoardLeague>(queryKeys.tracker('9'))?.playing).toEqual([
      expect.objectContaining({ id: 502 }),
    ]);
    await accept({ status: 'success' } as never);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Los viernes' })).toBeVisible());
  });

  it('si el servidor lo rechaza, vuelve a su hoja, la partida vuelve a la lista y avisa', async () => {
    await tap(await open());
    await screen.findByRole('heading', { name: 'Los viernes' });
    await reject(500, 'Error del servidor');
    expect(await screen.findByRole('button', { name: 'Quitar partida' })).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith('Error del servidor');
    expect(client.getQueryData<BoardLeague>(queryKeys.tracker('9'))?.tonight?.matches).toHaveLength(
      1,
    );
  });

  it('el diálogo de confirmación sigue ahí: sin confirmar no cambia nada ni se envía', async () => {
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    await tap(await open());
    await waitFor(() => expect(confirmAction).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Quitar partida' })).toBeInTheDocument();
    expect(deletes).toHaveLength(0);
  });
});

describe('hoja con la red a medias o con otro móvil', () => {
  type Sent = { method: string; path: string; json: Record<string, unknown> };
  let sheet: BoardMatch;
  let sent: Sent[];
  /** Lo que contesta el servidor a cada escritura, por orden; si se acaban, la hoja de ahora. */
  let answers: (() => BoardMatch)[];

  beforeEach(() => {
    sent = [];
    answers = [];
    sheet = match('ROUND_POINTS');
    vi.mocked(request).mockImplementation(async (path, options) => {
      const { method = 'GET', json } = (options ?? {}) as { method?: string; json?: unknown };
      if (method === 'GET') return path.startsWith('/board/9/matches/') ? sheet : served;
      sent.push({ method, path, json: json as Record<string, unknown> });
      return (answers.shift() ?? (() => sheet))();
    });
  });
  const fail = (status: number, message: string) => () => {
    throw new ApiError(status, message);
  };
  const note = async (value: string) => {
    fireEvent.change(await screen.findByLabelText('Puntos de Ana'), { target: { value } });
    await tap(screen.getByRole('button', { name: 'Apuntar' }));
  };

  it('repetir un apunte tras perderse la respuesta lleva la misma clave; el siguiente, otra', async () => {
    answers = [fail(0, 'Sin conexión')];
    show('/partida?m=501');
    await note('4');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Sin conexión'));
    await tap(await screen.findByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByText(/Falta la/)).not.toBeInTheDocument());
    await note('4');
    await waitFor(() => expect(sent).toHaveLength(3));
    const keys = sent.map((call) => call.json.clientRequestId);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('la ronda del otro que llega al enviar los datos extra no deja apuntar la misma dos veces', async () => {
    sheet = match('ROUND_POINTS', {
      fields: [{ key: 'color', label: 'Color', scope: 'PLAYER', type: 'TEXT' }],
    });
    show('/partida?m=501');
    fireEvent.change((await screen.findAllByLabelText('Color'))[0], { target: { value: 'Rojo' } });
    answers = [fail(409, 'Alguien ha cambiado la partida a la vez')];
    sheet = {
      ...sheet,
      version: 2,
      entries: [...sheet.entries, { ...sheet.entries[0], id: 902, number: 2 }],
    };
    await note('4');
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(sent.filter((call) => call.path.endsWith('/entries'))).toHaveLength(0);
    expect(await screen.findByText('Falta la ronda 2: 4 · 0 · 0')).toBeInTheDocument();
    // Reintentarla pregunta antes: la 2 ya está en la hoja.
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    await tap(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() =>
      expect(confirmAction).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'La ronda 2 ya está apuntada' }),
      ),
    );
    expect(sent.filter((call) => call.path.endsWith('/entries'))).toHaveLength(0);
  });

  it('dos toques en Revancha llevan la misma clave', async () => {
    sheet = finished(sheet);
    show('/partida?m=501');
    await doubleTap(await screen.findByRole('button', { name: 'Revancha' }));
    const keys = sent.map((call) => call.json.clientRequestId);
    expect(keys[0]).toBeTruthy();
    expect(new Set(keys).size).toBe(1);
  });

  it('datos extra de dos a la vez: tras el 409 se manda lo propio encima de lo del otro', async () => {
    sheet = match('ROUND_POINTS', {
      fields: [{ key: 'color', label: 'Color', scope: 'PLAYER', type: 'TEXT' }],
    });
    show('/partida?m=501');
    const color = (await screen.findAllByLabelText('Color'))[0];
    fireEvent.change(color, { target: { value: 'Rojo' } });
    answers = [fail(409, 'Alguien ha cambiado la partida a la vez')];
    sheet = {
      ...sheet,
      version: 2,
      fields: { mapa: 'Base' },
      sides: sheet.sides.map((side, index) => ({
        ...side,
        fields: (index === 0 ? { mano: 'sí' } : { color: 'Azul' }) as Record<string, string>,
      })),
    };
    await act(async () => void fireEvent.blur(color));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].json).toEqual({
      expectedVersion: 2,
      fields: { mapa: 'Base' },
      sideFields: { 701: { mano: 'sí', color: 'Rojo' } },
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['reabrir', 'Reabrir'],
    ['terminar', 'Terminar partida'],
  ])(
    'al %s, torneo, ranking e historial se marcan viejos sin pedir nada de más',
    async (_, name) => {
      if (name === 'Reabrir') sheet = finished(sheet);
      show('/partida?m=501');
      const button = await screen.findByRole('button', { name });
      const others = [
        queryKeys.boardTournament('9', '1'),
        queryKeys.boardStandings('9'),
        queryKeys.boardHistory('9'),
        queryKeys.boardPlayer('9', 11),
      ];
      others.forEach((key) => client.setQueryData(key, {}));
      vi.mocked(request).mockClear();
      await tap(button);
      await waitFor(() => expect(sent).toHaveLength(1));
      others.forEach((key) => expect(client.getQueryState(key)?.isInvalidated).toBe(true));
      // La hoja ya es la respuesta: solo se vuelve a pedir la liga.
      expect(client.getQueryState(queryKeys.boardMatch('9', '501'))?.isInvalidated).toBe(false);
      const reads = vi
        .mocked(request)
        .mock.calls.filter(([, options]) => !(options as { method?: string } | undefined)?.method);
      expect(reads.map(([path]) => path)).toEqual(['/board/9']);
    },
  );

  it('partida quitada por otro: lo dice una vez y vuelve a la mesa', async () => {
    show('/partida?m=501');
    await screen.findByLabelText('Puntos de Ana');
    vi.mocked(request).mockImplementation(async (path) => {
      if (path.startsWith('/board/9/matches/')) throw new ApiError(404, 'Partida no encontrada');
      return served;
    });
    await note('4');
    expect(await screen.findByRole('heading', { name: 'Los viernes' })).toBeInTheDocument();
    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ['Esta partida ya no existe: la han quitado'],
    ]);
  });
});
