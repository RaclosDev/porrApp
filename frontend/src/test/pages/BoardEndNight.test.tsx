import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BoardTable from '../../pages/BoardTable';
import BoardMatchPage from '../../pages/BoardMatchPage';
import { shareResult } from '../../components/board/shareCard';
import { request } from '../../services/http';
import { ApiError } from '../../services/apiError';
import { confirmAction } from '../../utils/confirmAction';
import { finished, league, match, summary } from '../boardFixtures';
import type { BoardLeague, NightHistory } from '../../services/endpoints/board';

vi.mock(import('../../services/http'), async (original) => ({
  ...(await original()),
  request: vi.fn(),
}));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));
vi.mock('../../components/board/shareCard', () => ({ shareResult: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../components/ActiveLeagueDropdown', () => ({
  default: ({ fallbackName }: { fallbackName: string }) => <h1>{fallbackName}</h1>,
}));

const tonight = { ...league().tonight!, closed: false, asked: false };
const loose = summary({ id: 502, status: 'PLAYING', gameName: 'Mus', entries: 0 });
const history: NightHistory = {
  id: 1,
  playedOn: '2026-12-04',
  title: null,
  format: null,
  matches: [summary()],
  scores: [
    { playerId: 11, name: 'Ana', leaguePoints: 3, wins: 1, played: 1 },
    { playerId: 12, name: 'Bea', leaguePoints: 1, wins: 0, played: 1 },
  ],
};

let served: BoardLeague;
let refuse: boolean;
let nights: NightHistory[];
const posts: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(confirmAction).mockResolvedValue(true);
  posts.length = 0;
  refuse = false;
  nights = [history];
  served = league({ playing: [], tonight, upcoming: [] });
  vi.mocked(request).mockImplementation(async (path, options) => {
    if ((options as { method?: string } | undefined)?.method === 'POST') {
      posts.push(path);
      if (refuse) throw new ApiError(500, 'Error del servidor');
      served = {
        ...served,
        playing: [],
        tonight: { ...served.tonight!, closed: path.endsWith('/close'), asked: false },
      };
      return served;
    }
    if (path.includes('/history')) return { nights, nextCursor: null };
    if (path.includes('/standings'))
      return {
        season: '2026',
        seasons: ['2026'],
        gameId: null,
        rows: [],
        games: [],
        mode: 'TOTAL',
      };
    if (path.includes('/matches/')) return finished(match('ROUND_POINTS'));
    return served;
  });
});

function show(path = '/') {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<BoardTable leagueId="9" />} />
          <Route path="/partida" element={<BoardMatchPage leagueId="9" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const endButton = () => screen.findByRole('button', { name: 'Terminar la noche' });
const tap = (element: HTMLElement) => act(async () => void fireEvent.click(element));

describe('Terminar la noche', () => {
  it('se cierra a mano, sale el podio y se comparte', async () => {
    show();
    expect(await screen.findByRole('heading', { name: 'Esta noche' })).toBeInTheDocument();
    await tap(await endButton());
    expect(posts).toEqual(['/board/9/nights/1/close']);
    const sheet = await screen.findByRole('dialog', { name: 'Noche terminada' });
    expect(within(sheet).getByLabelText('Podio de la noche')).toHaveTextContent('Ana');
    await tap(within(sheet).getByRole('button', { name: 'Compartir la noche' }));
    expect(shareResult).toHaveBeenCalledOnce();
    expect(screen.getByText('Última noche')).toBeInTheDocument();
    expect(screen.getByText(/Ganó/)).toBeInTheDocument();
    expect(screen.queryByText('Terminar la noche')).not.toBeInTheDocument();
  });

  it.each([
    [[loose], /Mus no tiene nada apuntado/],
    [[{ ...loose, entries: 2 }], /Mus se termina como está/],
    [[loose, { ...loose, id: 503 }], /Las partidas abiertas se terminan/],
    [[{ ...loose, tournamentRound: 1 }], /El torneo puede seguir otro día/],
  ])('avisa de lo que sigue abierto (%#)', async (playing, message) => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    served = league({ playing, tonight, upcoming: [] });
    show();
    await tap(await endButton());
    expect(confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringMatching(message) }),
    );
    expect(posts).toEqual([]);
  });

  it('con seis horas sin apuntar pregunta si siguen, y «Seguimos» la deja abierta', async () => {
    served = league({ playing: [loose], tonight: { ...tonight, asked: true }, upcoming: [] });
    show();
    expect(await screen.findByText('¿Seguís jugando?')).toBeInTheDocument();
    expect(await endButton()).toBeInTheDocument();
    await tap(screen.getByRole('button', { name: 'Seguimos' }));
    expect(posts).toEqual(['/board/9/nights/1/continue']);
    await waitFor(() => expect(screen.queryByText('¿Seguís jugando?')).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Nueva partida' })).toBeInTheDocument();
  });

  it('una noche sin puntos no saca podio, solo lo dice', async () => {
    nights = [{ ...history, scores: [] }];
    show();
    await tap(await endButton());
    expect(toast.success).toHaveBeenCalledWith('Noche terminada');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('si el servidor falla, la noche sigue abierta', async () => {
    refuse = true;
    show();
    await tap(await endButton());
    expect(toast.error).toHaveBeenCalled();
    expect(await endButton()).toBeInTheDocument();
  });

  it('la próxima quedada no tapa la noche en marcha', async () => {
    served = league({ playing: [], tonight });
    show();
    expect(await endButton()).toBeInTheDocument();
    expect(screen.queryByText('Próxima quedada:')).not.toBeInTheDocument();
  });

  it('también se termina desde el menú de una partida acabada de esta noche', async () => {
    show('/partida?m=501');
    await tap(await screen.findByRole('button', { name: 'Más opciones' }));
    await tap(await endButton());
    expect(posts).toEqual(['/board/9/nights/1/close']);
    expect(await screen.findByRole('dialog', { name: 'Noche terminada' })).toBeInTheDocument();
  });

  it('un servidor antiguo, que no dice si está cerrada, no enseña el botón', async () => {
    served = league({ playing: [], upcoming: [] });
    show();
    await screen.findByText('La mesa está libre');
    expect(screen.queryByRole('button', { name: 'Terminar la noche' })).not.toBeInTheDocument();
  });
});
