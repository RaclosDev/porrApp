import { cleanup, act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, getSelectMenu } from '../selectMenu';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BoardTable from '../../pages/BoardTable';
import BoardMatchPage from '../../pages/BoardMatchPage';
import BoardRanking from '../../pages/BoardRanking';
import BoardHistory from '../../pages/BoardHistory';
import BoardLeaguePage from '../../pages/BoardLeaguePage';
import BoardTournament from '../../pages/BoardTournament';
import BoardWatch from '../../pages/BoardWatch';
import { request } from '../../services/http';
import { ApiError } from '../../services/apiError';
import { LIVE_OFFLINE_POLL_MS, setSocketConnected } from '../../services/socketStatus';
import { useAppStore } from '../../store/useAppStore';
import { confirmAction } from '../../utils/confirmAction';
import { clearAllDrafts, clearDraftsExceptOf, writeDraft } from '../../utils/drafts';
import { unsavedChangesMessage, useUnsavedChangesStore } from '../../utils/unsavedChanges';
import { shareResult } from '../../components/board/shareCard';
import { finished, league, match, summary } from '../boardFixtures';
import type {
  BoardField,
  BoardLeague,
  BoardMatch,
  BoardStandings,
  BoardTournament as Tournament,
  NightHistory,
  PlayerProfile,
} from '../../services/endpoints/board';

vi.mock(import('../../services/http'), async (original) => ({
  ...(await original()),
  request: vi.fn(),
}));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn().mockResolvedValue(true) }));
vi.mock('../../utils/leagueInvite', () => ({ copyWithToast: vi.fn() }));
vi.mock('../../components/board/shareCard', () => ({ shareResult: vi.fn() }));
vi.mock('../../components/ActiveLeagueDropdown', () => ({
  default: ({ fallbackName }: { fallbackName: string }) => <h1>{fallbackName}</h1>,
}));

const catalog = [
  {
    key: 'chinchon',
    name: 'Chinchón',
    category: 'Baraja española',
    aliases: ['chinchon'],
    sheet: 'ROUND_POINTS',
    rules: { direction: 'LOW', target: 100, atTarget: 'OUT' },
    minPlayers: 2,
    maxPlayers: 8,
    hint: 'Se queda fuera quien pasa de 100.',
  },
  {
    key: 'catan',
    name: 'Catán',
    category: 'Eurogames',
    aliases: ['catan', 'colonos'],
    sheet: 'WINNER',
    rules: {},
    minPlayers: 3,
    maxPlayers: 4,
  },
];

const standings: BoardStandings = {
  season: '2026',
  seasons: ['2026', '2025'],
  gameId: null,
  rows: [
    {
      playerId: 11,
      name: 'Ana',
      leaguePoints: 3,
      played: 1,
      wins: 1,
      winRate: 100,
      average: 13,
      qualified: true,
      streak: 2,
    },
    {
      playerId: 13,
      name: 'Carlos',
      leaguePoints: 3,
      played: 1,
      wins: 0,
      winRate: 0,
      average: 24,
      qualified: true,
      streak: 0,
    },
    {
      playerId: 12,
      name: 'Bea',
      leaguePoints: 0,
      played: 1,
      wins: 0,
      winRate: 0,
      average: 33,
      qualified: true,
      streak: -1,
    },
  ],
  games: [{ gameId: 301, name: 'Chinchón', played: 1, leaderPlayerId: 11, leaderName: 'Ana' }],
  mode: 'TOTAL',
  minPlayed: 1,
};

const night: NightHistory = {
  id: 1,
  playedOn: '2026-12-04',
  title: 'Noche de Catan',
  format: 'SWISS',
  matches: [summary(), summary({ id: 503, status: 'PLAYING' })],
  scores: [
    { playerId: 11, name: 'Ana', leaguePoints: 3, wins: 1, played: 1 },
    { playerId: 12, name: 'Bea', leaguePoints: 1, wins: 0, played: 1 },
  ],
};

const profile: PlayerProfile = {
  id: 11,
  name: 'Ana',
  linked: true,
  played: 4,
  wins: 3,
  leaguePoints: 10,
  bestStreak: 2,
  streak: 1,
  games: [
    { gameId: 301, name: 'Chinchón', played: 4, wins: 3, bestTotal: 8 },
    { gameId: 302, name: 'Mus', played: 0, wins: 0, bestTotal: null },
  ],
  rivals: [
    { playerId: 12, name: 'Bea', together: 4, ahead: 3, behind: 1 },
    { playerId: 13, name: 'Carlos', together: 3, ahead: 0, behind: 2 },
  ],
  fieldStats: [
    { gameId: 301, gameName: 'Chinchón', field: 'Empieza', value: 'true', played: 2, wins: 1 },
  ],
  recent: [summary()],
};

const tournament = (overrides: Partial<Tournament> = {}): Tournament => ({
  nightId: 1,
  format: 'SWISS',
  gameId: 301,
  gameName: 'Magic',
  round: 1,
  roundOpen: false,
  finished: false,
  table: [
    {
      playerId: 11,
      name: 'Ana',
      points: 3,
      played: 1,
      wins: 1,
      draws: 0,
      losses: 0,
      opponentsRate: 0,
      scoreDiff: 2,
      eliminated: false,
    },
    {
      playerId: 12,
      name: 'Bea',
      points: 0,
      played: 1,
      wins: 0,
      draws: 0,
      losses: 1,
      opponentsRate: 100,
      scoreDiff: -2,
      eliminated: true,
    },
  ],
  matches: [
    summary({ tournamentRound: 1 }),
    summary({ id: 504, tournamentRound: 1, status: 'PLAYING' }),
  ],
  ...overrides,
});

let state: { league: BoardLeague; match: BoardMatch };
const calls: { method: string; path: string; json?: unknown }[] = [];

/** Un servidor de mentira: cada ruta de la API de juegos con su respuesta. */
function fakeServer(path: string, options: { method?: string; json?: unknown } = {}) {
  const method = options.method ?? 'GET';
  calls.push({ method, path, json: options.json });
  const bare = path.split('?')[0];
  if (method === 'GET') {
    if (bare === '/board/9') return state.league;
    if (bare === '/board/catalog') return catalog;
    if (bare === '/board/9/standings') return standings;
    if (bare === '/board/9/history')
      return path.includes('cursor')
        ? { nights: [{ ...night, id: 2, title: null, format: null, scores: [] }], nextCursor: null }
        : { nights: [night], nextCursor: 'c2' };
    if (bare.startsWith('/board/9/players/')) return profile;
    if (bare.endsWith('/tournament'))
      return calls.some((call) => call.path.includes('/tournament/next'))
        ? tournament({ round: 2, roundOpen: true })
        : tournament();
    if (bare.startsWith('/board/watch/')) {
      if (bare.endsWith('/caducado')) throw new ApiError(404, 'Esta partida ya no se puede ver');
      return { match: state.match };
    }
    if (bare.startsWith('/board/9/matches/')) return state.match;
  }
  if (bare.endsWith('/tournament/next')) return tournament({ round: 2, roundOpen: true });
  if (bare === '/board/9/tournaments') return tournament();
  if (bare === '/board/9/games' && method === 'POST')
    return { ...state.league.games[0], id: 303, name: 'Catán' };
  if (bare === '/board/9/matches' && method === 'POST') return state.match;
  if (bare.startsWith('/board/9/matches/')) {
    if (method === 'DELETE' && !bare.includes('/entries/')) return {};
    if (bare.endsWith('/finish')) return finished(state.match);
    if (bare.endsWith('/rematch')) return { ...state.match, id: 777 };
    return state.match;
  }
  if (bare === '/board/9' && method === 'DELETE') return {};
  if (bare.endsWith('/leave')) return {};
  return state.league;
}

let client: QueryClient;
function show(path: string) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<BoardTable leagueId="9" />} />
          <Route path="/partida" element={<BoardMatchPage leagueId="9" />} />
          <Route path="/ranking" element={<BoardRanking leagueId="9" />} />
          <Route path="/historico" element={<BoardHistory leagueId="9" />} />
          <Route path="/liga-juegos" element={<BoardLeaguePage leagueId="9" />} />
          <Route path="/torneo" element={<BoardTournament leagueId="9" />} />
          <Route path="/ver/:token" element={<BoardWatch />} />
          <Route path="/mis-ligas" element={<p>Mis ligas</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sent = (method: string, fragment: string) =>
  calls.find((call) => call.method === method && call.path.includes(fragment));

beforeEach(() => {
  calls.length = 0;
  state = { league: league(), match: match('ROUND_POINTS') };
  vi.mocked(request).mockImplementation(async (path, options) =>
    fakeServer(path, options as { method?: string; json?: unknown }),
  );
});

// El editor abierto al acabar una prueba deja su entrada en el historial, y quitarla lleva un momento: sin
// esperar, ese «Atrás» puede llegar a la siguiente y cerrarle el suyo.
afterEach(async () => {
  cleanup();
  await waitFor(() => expect(window.history.state?.porrappDialog).toBeUndefined());
});

describe('Mesa de la liga de juegos', () => {
  it('enseña la escena, lo que está en juego, la quedada y lo de esta noche', async () => {
    show('/');
    expect(await screen.findByRole('heading', { name: 'Los viernes' })).toBeInTheDocument();
    expect(screen.getByText('Mus en juego')).toBeInTheDocument();
    expect(screen.getByText('Líder')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Noche de Catan' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Van' })).toHaveTextContent('Bea');
    expect(screen.getByRole('heading', { name: 'Esta noche' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Voy' }));
    await waitFor(() => expect(sent('PUT', '/nights/2/answer')).toBeDefined());
  });

  it('quien entra sin jugador dice quién es; con torneo hoy, enlaza a él', async () => {
    state.league = league({
      myPlayerId: null,
      canSayWho: true,
      playing: [summary({ id: 502, status: 'PLAYING' }), summary({ id: 505, status: 'PLAYING' })],
      tonight: { ...league().tonight!, format: 'SWISS' },
      upcoming: [{ ...league().upcoming[0], title: null, attendance: [] }],
    });
    show('/');
    expect(await screen.findByText('2 partidas en juego')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver el torneo' })).toHaveAttribute(
      'href',
      '/torneo?n=1',
    );
    expect(screen.getByText('Nadie ha dicho que va todavía.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Soy Bea' }));
    await waitFor(() => expect(sent('PUT', '/board/9/me')).toBeDefined());
  });

  it('la quedada de hoy se ve y se contesta; un torneo de otro día sin acabar tiene su enlace', async () => {
    state.league = league({
      tonight: {
        ...league().tonight!,
        scheduled: true,
        matches: [],
        attendance: [{ playerId: 13, answer: 'YES' }],
      },
      upcoming: [],
      openTournaments: [{ nightId: 7, playedOn: '2026-12-02', gameName: 'Magic' }],
    });
    show('/');
    expect(await screen.findByRole('heading', { name: 'Quedada de hoy' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Van' })).toHaveTextContent('Carlos');
    expect(screen.getByRole('link', { name: /Torneo de Magic/ })).toHaveAttribute(
      'href',
      '/torneo?n=7',
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Voy' }));
    await waitFor(() => expect(sent('PUT', '/nights/1/answer')).toBeDefined());
  });

  it('«¿Vienes?» se recorre con las flechas sin mandar nada hasta elegir', async () => {
    show('/');
    const group = (await screen.findAllByRole('radiogroup', { name: '¿Vienes?' }))[0];
    const options = within(group).getAllByRole('radio');
    expect(options.filter((option) => option.tabIndex === 0)).toHaveLength(1);
    options[0].focus();
    fireEvent.keyDown(options[0], { key: 'ArrowRight' });
    expect(options[1]).toHaveFocus();
    fireEvent.keyDown(options[1], { key: 'ArrowLeft' });
    fireEvent.keyDown(options[0], { key: 'ArrowLeft' });
    expect(options[2]).toHaveFocus();
    expect(sent('PUT', '/answer')).toBeUndefined();
  });

  it('«Hoy» no cuenta la que sigue abierta de otro día', async () => {
    show('/');
    const metric = (await screen.findByText('Hoy')).parentElement!;
    // Una terminada hoy; la que está en juego es de un torneo de otro día.
    await waitFor(() => expect(metric).toHaveTextContent(/Hoy1$/));
  });

  it('liga vacía: la mesa libre va sin cifras y lleva directa a elegir juego', async () => {
    state.league = league({ games: [], playing: [], tonight: null, upcoming: [], leader: null });
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.includes('/standings')
        ? { ...standings, rows: [], games: [] }
        : fakeServer(path, options as { method?: string }),
    );
    show('/');
    expect(await screen.findByText('La mesa está libre')).toBeInTheDocument();
    expect(screen.queryByText('Líder')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nueva partida' }));
    expect(await screen.findByText('Buscar juego')).toBeInTheDocument();
    // Sin juegos en la liga no hay a dónde cancelar.
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
  });

  it('si la liga no carga, lo dice', async () => {
    vi.mocked(request).mockRejectedValue(new Error('No encontrada'));
    show('/');
    expect(
      await screen.findByText(/No encontrada|no está disponible|No se puede/i),
    ).toBeInTheDocument();
  });
});

describe('Nueva partida', () => {
  it('elige juego, jugadores, equipos y empieza', async () => {
    show('/partida');
    expect(await screen.findByRole('heading', { name: 'Nueva partida' })).toBeInTheDocument();
    // Mus va por parejas: salen los equipos.
    fireEvent.click(screen.getByRole('radio', { name: 'Mus' }));
    // Salen marcados quienes jugaron la última partida de hoy: Ana y Bea.
    fireEvent.click(screen.getByRole('button', { name: 'Carlos' }));
    chooseOption(getSelectMenu('Cuántos equipos'), '3');
    fireEvent.click(screen.getByRole('button', { name: 'Al azar' }));
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Equipo de Bea' })).getByRole('radio', {
        name: '1',
      }),
    );

    fireEvent.change(screen.getByLabelText('Nombre de alguien nuevo'), {
      target: { value: 'Dani' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }));
    await waitFor(() => expect(sent('POST', '/board/9/players')).toBeDefined());

    fireEvent.change(screen.getByLabelText('Nombre del equipo 1'), {
      target: { value: 'Los de siempre' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
    await waitFor(() => expect(sent('POST', '/board/9/matches')).toBeDefined());
    expect(sent('POST', '/board/9/matches')?.json).toMatchObject({
      gameId: 302,
      sideNames: expect.arrayContaining(['Los de siempre']),
    });
    expect(await screen.findByRole('heading', { name: 'Chinchón' })).toBeInTheDocument();
  });

  it('el juego y los equipos se recorren con las flechas', async () => {
    state.league = league({ playing: [] });
    show('/partida');
    const chinchon = await screen.findByRole('radio', { name: 'Chinchón' });
    expect(chinchon).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(chinchon, { key: 'ArrowRight' });
    const mus = screen.getByRole('radio', { name: 'Mus' });
    expect(mus).toHaveFocus();
    expect(mus).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /Otro juego/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('radio', { name: 'Mus' })).toHaveFocus();
  });

  it('los de la última partida vienen marcados y se quitan de golpe', async () => {
    show('/partida');
    expect(await screen.findByText(/Los de la última partida/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ana' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Vaciar' }));
    expect(screen.getByRole('button', { name: 'Ana' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText(/Vienen marcados/)).not.toBeInTheDocument();
  });

  it('busca en el catálogo, ajusta una plantilla o crea un juego propio', async () => {
    show('/partida');
    fireEvent.click(await screen.findByRole('button', { name: /Otro juego/ }));
    fireEvent.change(await screen.findByLabelText('Buscar juego'), {
      target: { value: 'colonos' },
    });
    expect(await screen.findByRole('button', { name: /^Catán/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ajustar Catán antes de añadirlo' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('Catán');
    fireEvent.click(screen.getByRole('radio', { name: /Puntos por ronda/ }));
    fireEvent.change(screen.getByLabelText('Objetivo de puntos'), { target: { value: '10' } });
    chooseOption(getSelectMenu('Al llegar al objetivo'), 'OUT');
    chooseOption(getSelectMenu('Cómo se reparten'), 'CUSTOM');
    fireEvent.change(screen.getByLabelText('Puntos por puesto'), {
      target: { value: '5, 2, 1' },
    });
    fireEvent.change(screen.getByLabelText('Nombre del dato'), { target: { value: 'Color' } });
    chooseOption(getSelectMenu('Tipo'), 'CHOICE');
    fireEvent.change(screen.getByLabelText('Opciones (separadas por comas)'), {
      target: { value: 'Rojo, Azul' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    fireEvent.change(screen.getByLabelText('Nombre del dato'), { target: { value: 'Puntos' } });
    chooseOption(getSelectMenu('De'), 'ROUND');
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Color' }));
    fireEvent.click(screen.getByRole('button', { name: 'Añadir a la liga' }));
    await waitFor(() => expect(sent('POST', '/board/9/games')).toBeDefined());
    expect(sent('POST', '/board/9/games')?.json).toMatchObject({
      templateKey: 'catan',
      sheet: 'ROUND_POINTS',
      rules: { target: 10, atTarget: 'OUT', leaguePoints: [5, 2, 1] },
    });
  });

  it('sin resultados ofrece crearlo y se puede cancelar', async () => {
    show('/partida');
    fireEvent.click(await screen.findByRole('button', { name: /Otro juego/ }));
    fireEvent.change(await screen.findByLabelText('Buscar juego'), { target: { value: 'zzz' } });
    expect(
      await screen.findByText('No está en el catálogo. Créalo en un momento:'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Crear «zzz»' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('zzz');
    for (const sheet of [
      'Ganador',
      'Rondas ganadas',
      'Por juegos',
      'Resultado final',
      'Uno contra uno',
      'Cooperativo',
    ]) {
      const option = screen.queryByRole('radio', { name: new RegExp(sheet) });
      if (option) fireEvent.click(option);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await screen.findByLabelText('Buscar juego');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByLabelText('Buscar juego')).not.toBeInTheDocument();
  });
});

describe('Hoja de la partida', () => {
  it('apunta, termina, comparte y pide la revancha', async () => {
    show('/partida?m=501');
    fireEvent.change(await screen.findByLabelText('Puntos de Ana'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    await waitFor(() => expect(sent('POST', '/matches/501/entries')).toBeDefined());

    fireEvent.click(screen.getByRole('row', { name: /^1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar corrección' }));
    await waitFor(() => expect(sent('PUT', '/matches/501/entries/901')).toBeDefined());
    fireEvent.click(screen.getByRole('row', { name: /^1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Borrar este apunte' }));
    await waitFor(() => expect(sent('DELETE', '/entries/901')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Enlace para mirar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Terminar partida' }));
    expect(await screen.findByText('Gana Ana')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Compartir' }));
    expect(shareResult).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir' }));
    await waitFor(() => expect(sent('POST', '/matches/501/reopen')).toBeDefined());
  });

  it('revancha y otro juego', async () => {
    state.match = finished(match('WINNER'));
    show('/partida?m=501');
    fireEvent.click(await screen.findByRole('button', { name: 'Revancha' }));
    await waitFor(() => expect(sent('POST', '/matches/501/rematch')).toBeDefined());
    // La revancha abre su propia hoja; hasta que no carga, «Otro juego» sería el de la partida anterior.
    await waitFor(() => expect(sent('GET', '/matches/777')).toBeDefined(), { timeout: 5000 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Revancha' })).toBeEnabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Otro juego' }));
    expect(
      await screen.findByRole('heading', { name: 'Nueva partida' }, { timeout: 5000 }),
    ).toBeInTheDocument();
  });

  it('cambia los equipos antes de apuntar y guarda los datos extra', async () => {
    state.match = match(
      'SETS',
      {
        teams: 'TEAMS',
        setPoints: 40,
        fields: [{ key: 'mano', label: 'Mano', scope: 'MATCH', type: 'TEXT' }],
      },
      { entries: [] },
    );
    state.match.sides[1].name = 'Las Fieras';
    show('/partida?m=501');
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar equipos' }));
    expect(screen.getByRole('heading', { name: 'Equipos' })).toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Lado de Carlos' })).getByRole('radio', {
        name: '1',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(sent('PUT', '/matches/501/sides')).toBeDefined());
    expect(sent('PUT', '/matches/501/sides')?.json).toMatchObject({
      expectedVersion: state.match.version,
      sides: [[11, 13], [12]],
      sideNames: ['', 'Las Fieras'],
    });

    fireEvent.change(await screen.findByLabelText('Mano'), { target: { value: 'Ana' } });
    fireEvent.blur(screen.getByLabelText('Mano'));
    await waitFor(() => expect(sent('PUT', '/matches/501/fields')).toBeDefined());
    expect(sent('PUT', '/matches/501/fields')?.json).toMatchObject({
      expectedVersion: state.match.version,
    });
  });

  it('cancelar «Cambiar equipos» deja la ronda escrita como estaba', async () => {
    state.match = match('ROUND_POINTS', { teams: 'TEAMS' }, { entries: [] });
    show('/partida?m=501');
    fireEvent.change(await screen.findByLabelText('Puntos de Ana'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar equipos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByLabelText('Puntos de Ana')).toHaveValue('4');
  });

  it('si otro cambia los equipos mientras se escribe la primera ronda, se avisa y no se apunta a nadie', async () => {
    const told = vi.spyOn(toast, 'error');
    const base = match('ROUND_POINTS', { teams: 'TEAMS' }, { entries: [] });
    /** Los mismos nombres en otros lados: los del servidor son siempre nuevos. */
    const regrouped = (from: number) => ({
      ...base,
      version: base.version + from,
      sides: base.sides.map((side) => ({ ...side, id: side.id + from })),
      state: {
        ...base.state,
        sides: base.state.sides.map((side) => ({ ...side, sideId: side.sideId + from })),
      },
    });
    state.match = base;
    show('/partida?m=501');
    const ana = async () => await screen.findByLabelText('Puntos de Ana');
    fireEvent.change(await ana(), { target: { value: '4' } });
    state.match = regrouped(100);
    await act(async () => void (await client.refetchQueries()));
    await waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    expect(told).toHaveBeenCalledWith(expect.stringMatching(/Han cambiado los equipos/));
    expect(await ana()).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Apuntar' })).toBeDisabled();

    // Sin nada escrito no se dice nada.
    state.match = regrouped(200);
    await act(async () => void (await client.refetchQueries()));
    expect(told).toHaveBeenCalledTimes(1);
    expect(sent('POST', '/entries')).toBeUndefined();
    told.mockRestore();
  });

  describe('lo escrito sigue ahí al volver (sesión caducada)', () => {
    const typed = async (name: string, value: string) =>
      fireEvent.change(await screen.findByLabelText(name), { target: { value } });
    /** Caduca la sesión, la hoja se va y se vuelve a entrar con la misma cuenta. */
    const comeBack = (unmount: () => void) => {
      unmount();
      clearDraftsExceptOf('7');
      return show('/partida?m=501');
    };
    beforeEach(() => useAppStore.setState({ userId: '7' }));
    afterEach(() => {
      clearAllDrafts();
      useAppStore.setState({ userId: '' });
    });

    it('la ronda a medias vuelve, se apunta y ya no sale más', async () => {
      const first = show('/partida?m=501');
      await typed('Puntos de Ana', '4');
      await typed('Puntos de Bea', '-');
      const second = comeBack(first.unmount);
      expect(await screen.findByLabelText('Puntos de Ana')).toHaveValue('4');
      expect(screen.queryByText(/ya está apuntada/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
      await waitFor(() => expect(sent('POST', '/entries')).toBeDefined());
      await waitFor(() => expect(screen.getByLabelText('Puntos de Ana')).toHaveValue(''));
      comeBack(second.unmount);
      expect(await screen.findByLabelText('Puntos de Ana')).toHaveValue('');
    });

    it('si mientras tanto otro apuntó una ronda, lo dice', async () => {
      const first = show('/partida?m=501');
      await typed('Puntos de Ana', '4');
      const [entry] = state.match.entries;
      state.match = { ...state.match, entries: [entry, { ...entry, id: 902, number: 2 }] };
      comeBack(first.unmount);
      expect(await screen.findByLabelText('Puntos de Ana')).toHaveValue('4');
      expect(screen.getByText('La ronda 2 ya está apuntada.')).toBeInTheDocument();
    });

    it('una corrección vuelve abierta; cancelada, no', async () => {
      const first = show('/partida?m=501');
      fireEvent.click(await screen.findByRole('button', { name: '1: corregir' }));
      const editor = () => screen.findByRole('group', { name: 'Corregir el apunte' });
      const ana = async () => within(await editor()).getByLabelText('Puntos de Ana');
      fireEvent.change(await ana(), { target: { value: '33' } });
      const second = comeBack(first.unmount);
      expect(await ana()).toHaveValue('33');
      fireEvent.click(within(await editor()).getByRole('button', { name: 'Cancelar' }));
      comeBack(second.unmount);
      await screen.findByRole('button', { name: '1: corregir' });
      expect(screen.queryByRole('group', { name: 'Corregir el apunte' })).not.toBeInTheDocument();
    });

    it('un resultado que otro cerró entretanto se ve y se avisa', async () => {
      state.match = match('FINAL', {}, { entries: [] });
      const first = show('/partida?m=501');
      await typed('Puntos de Ana', '7');
      state.match = { ...finished(match('FINAL')), canEdit: false };
      comeBack(first.unmount);
      expect(await screen.findByLabelText('Puntos de Ana')).toHaveValue('7');
      expect(screen.getByText(/no está guardado/)).toBeInTheDocument();
    });

    it('los datos extra vuelven y salen con lo siguiente que se envía', async () => {
      state.match = match('ROUND_POINTS', {
        fields: [{ key: 'color', label: 'Color', scope: 'MATCH', type: 'TEXT' }],
      });
      const first = show('/partida?m=501');
      await typed('Color', 'Rojo');
      comeBack(first.unmount);
      expect(await screen.findByLabelText('Color')).toHaveValue('Rojo');
      await typed('Puntos de Ana', '4');
      fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
      await waitFor(() =>
        expect(sent('PUT', '/fields')?.json).toMatchObject({ fields: { color: 'Rojo' } }),
      );
    });

    it('con otros lados no se pone lo de antes', async () => {
      const first = show('/partida?m=501');
      await typed('Puntos de Ana', '4');
      state.match = {
        ...state.match,
        sides: state.match.sides.map((side) => ({ ...side, id: side.id + 100 })),
      };
      comeBack(first.unmount);
      expect(await screen.findByLabelText('Puntos de Ana')).toHaveValue('');
    });
  });

  it('por bandos: reabierta, se cambian los bandos sin perder el resultado; en torneo, no', async () => {
    state.match = match('WINNER', { teams: 'FACTIONS' });
    const { unmount } = show('/partida?m=501');
    // Reabierta sin querer, se vuelve a cerrar tal como estaba.
    expect(await screen.findByRole('button', { name: 'Terminar partida' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar bandos' }));
    const move = (name: string, side: string) =>
      fireEvent.click(
        within(screen.getByRole('radiogroup', { name: `Lado de ${name}` })).getByRole('radio', {
          name: side,
        }),
      );
    const row = (name: string) =>
      screen.getByRole('radiogroup', { name: `Lado de ${name}` }).closest('li');
    expect(row('Ana')).toHaveTextContent('Ana · ganador');
    expect(screen.getAllByText(/ganador/)).toHaveLength(1);
    // Con el resultado puesto, un bando vacío movería los puntos de sitio.
    move('Carlos', '2');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    move('Ana', '3');
    move('Bea', '1');
    expect(row('Bea')).toHaveTextContent('Bea · ganador');
    expect(row('Ana')).not.toHaveTextContent('ganador');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(sent('PUT', '/matches/501/sides')).toBeDefined());
    expect(sent('PUT', '/matches/501/sides')?.json).toMatchObject({ sides: [[12], [13], [11]] });
    unmount();

    state.match = match('WINNER', { teams: 'FACTIONS' }, { tournamentRound: 1 });
    show('/partida?m=501');
    await screen.findByRole('region', { name: 'Apuntar' });
    expect(screen.queryByRole('button', { name: 'Cambiar bandos' })).not.toBeInTheDocument();
  });

  it('apuntar, corregir, borrar y terminar llevan la versión de la hoja que se tiene delante', async () => {
    state.match = { ...match('ROUND_POINTS'), version: 7 };
    show('/partida?m=501');
    fireEvent.change(await screen.findByLabelText('Puntos de Ana'), { target: { value: '4' } });
    // Otro móvil apunta entretanto: la respuesta trae la hoja nueva y lo siguiente parte de ella.
    state.match = { ...state.match, version: 8 };
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    await waitFor(() => expect(sent('POST', '/matches/501/entries')).toBeDefined());
    expect(sent('POST', '/matches/501/entries')?.json).toMatchObject({ expectedVersion: 7 });

    fireEvent.click(await screen.findByRole('row', { name: /^1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar corrección' }));
    await waitFor(() => expect(sent('PUT', '/matches/501/entries/901')).toBeDefined());
    expect(sent('PUT', '/matches/501/entries/901')?.json).toMatchObject({ expectedVersion: 8 });
    fireEvent.click(screen.getByRole('row', { name: /^1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Borrar este apunte' }));
    await waitFor(() => expect(sent('DELETE', '/entries/901?version=8')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Terminar partida' }));
    await waitFor(() => expect(sent('POST', '/matches/501/finish')).toBeDefined());
    expect(sent('POST', '/matches/501/finish')?.json).toEqual({ expectedVersion: 8 });
  });

  it('si otro móvil cambió la partida (409), avisa y vuelve a pedir la hoja', async () => {
    show('/partida?m=501');
    fireEvent.change(await screen.findByLabelText('Puntos de Ana'), { target: { value: '4' } });
    const sheetRequests = () =>
      calls.filter((call) => call.method === 'GET' && call.path === '/board/9/matches/501').length;
    const before = sheetRequests();
    vi.mocked(request).mockImplementation(async (path, options) => {
      if (options?.method === 'POST' && path.endsWith('/entries')) {
        throw new ApiError(409, 'Alguien ha cambiado la partida a la vez');
      }
      return fakeServer(path, options as { method?: string; json?: unknown });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    await waitFor(() => expect(sheetRequests()).toBeGreaterThan(before));
  });

  it('quitar la partida vuelve a la Mesa', async () => {
    show('/partida?m=501');
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar partida' }));
    await waitFor(() => expect(sent('DELETE', '/board/9/matches/501')).toBeDefined());
    expect(await screen.findByRole('heading', { name: 'Los viernes' })).toBeInTheDocument();
  });

  it('se ve en directo sin cuenta y avisa si ya no está', async () => {
    const { unmount } = show('/ver/tok');
    expect(await screen.findByRole('heading', { name: 'Chinchón' })).toBeInTheDocument();
    expect(screen.getByText(/^En directo/)).toBeInTheDocument();
    unmount();
    show('/ver/caducado');
    expect(
      await screen.findByRole('heading', { name: 'Partida no disponible' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('mirando en directo, si la borran se dice', async () => {
    show('/ver/tok');
    expect(await screen.findByRole('heading', { name: 'Chinchón' })).toBeInTheDocument();
    vi.mocked(request).mockRejectedValue(new ApiError(404, 'Esta partida ya no se puede ver'));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await vi.advanceTimersByTimeAsync(5100);
      fireEvent.focus(window);
      expect(
        await screen.findByRole('heading', { name: 'Partida no disponible' }, { timeout: 8000 }),
      ).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  }, 15_000);

  it('si mirar la partida falla por el servidor, se puede reintentar', async () => {
    vi.mocked(request).mockRejectedValueOnce(new ApiError(500, 'Error del servidor'));
    show('/ver/tok');
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'Chinchón' })).toBeInTheDocument();
  });
});

describe('Ranking, historial, ficha y torneo', () => {
  it('el juego, la temporada y el orden elegidos siguen al volver; un juego borrado, no', async () => {
    const asked = () => calls.filter((call) => call.path.includes('/standings')).at(-1)?.path;
    const mus = { ...standings.games[0], gameId: 302, name: 'Mus' };
    vi.mocked(request).mockImplementation(async (path, options) => {
      const answer = fakeServer(path, options as { method?: string });
      return answer === standings
        ? { ...standings, games: [...standings.games, mus], mode: 'AVERAGE' }
        : answer;
    });
    const { unmount } = show('/ranking');
    await screen.findByRole('heading', { name: 'Ranking', level: 2 });
    chooseOption(getSelectMenu('Juego'), '301');
    chooseOption(getSelectMenu('Temporada'), '2025');
    chooseOption(getSelectMenu('Orden del ranking'), 'AVERAGE');
    await waitFor(() => expect(asked()).toMatch(/AVERAGE.*game=301.*2025/));
    const wanted = asked();
    unmount();
    calls.length = 0;
    const again = show('/ranking');
    await screen.findByRole('heading', { name: 'Ranking', level: 2 });
    expect(asked()).toBe(wanted);
    again.unmount();
    state.league = league({ games: [league().games[1]] });
    show('/ranking');
    await screen.findByRole('heading', { name: 'Ranking', level: 2 });
    await waitFor(() => expect(asked()).not.toContain('301'));
    window.history.replaceState(null, '');
  });

  it('torneo con la liga caída: «Reintentar» vuelve a pedir la liga', async () => {
    let down = true;
    vi.mocked(request).mockImplementation(async (path, options) => {
      if (down && path === '/board/9') throw new ApiError(500, 'Falla el servidor');
      return fakeServer(path, options as { method?: string });
    });
    show('/torneo?n=1');
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    down = false;
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'Torneo de Magic' })).toBeInTheDocument();
  });

  it('ranking por puntos con podio, sin Elo, por juego y por temporada', async () => {
    show('/ranking');
    expect(
      await screen.findByRole('list', { name: 'Podio de la liga por puntos' }),
    ).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Jugador', 'Puntos', 'Partidas', 'Victorias']);
    expect(screen.queryByText(/elo/i)).not.toBeInTheDocument();
    // Ana y Carlos empatan a puntos: manda quien tiene más victorias.
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Ana');
  });

  it('el ranking se puede ordenar por la media: quien ha jugado poco queda sin puesto', async () => {
    show('/ranking');
    fireEvent.click(await screen.findByRole('button', { name: 'Orden del ranking: Puntos' }));
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.includes('mode=AVERAGE')
        ? {
            ...standings,
            mode: 'AVERAGE',
            minPlayed: 2,
            rows: standings.rows.map((row, index) => ({ ...row, qualified: index === 0 })),
          }
        : fakeServer(path, options as { method?: string; json?: unknown }),
    );
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Media por partida', hidden: true }));
    expect(await screen.findByRole('columnheader', { name: 'Media' })).toBeInTheDocument();
    expect(screen.getByText(/puesto a partir de 2 partidas/)).toBeInTheDocument();
    expect(screen.getAllByLabelText('Sin puesto todavía').length).toBe(standings.rows.length - 1);
    expect(screen.getByRole('list', { name: 'Podio de la liga por puntos' })).toHaveTextContent(
      'de media',
    );
  });

  it('la media sale con los decimales con los que se ordena', async () => {
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.includes('/standings')
        ? {
            ...standings,
            mode: 'AVERAGE',
            rows: standings.rows.map((row, index) => ({ ...row, average: 2.33 - index / 50 })),
          }
        : fakeServer(path, options as { method?: string }),
    );
    show('/ranking');
    const table = await screen.findByRole('table');
    expect(within(table).getByText('2,33')).toBeInTheDocument();
    expect(within(table).getByText('2,31')).toBeInTheDocument();
  });

  it('el juego elegido sigue en el menú en una temporada en la que no se jugó', async () => {
    const mus = { ...standings.games[0], gameId: 302, name: 'Mus' };
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.includes('season=2025')
        ? { ...standings, season: '2025', rows: [], games: standings.games }
        : path.includes('/standings')
          ? { ...standings, games: [...standings.games, mus] }
          : fakeServer(path, options as { method?: string }),
    );
    show('/ranking');
    await screen.findByRole('table');
    chooseOption(getSelectMenu('Juego'), '302');
    chooseOption(getSelectMenu('Temporada'), '2025');
    expect(await screen.findByText('Sin ranking todavía')).toBeInTheDocument();
    expect(getSelectMenu('Juego')).toHaveTextContent('Mus');
  });

  it('el cromo da el puesto con los puntos de la temporada y, aparte, los de siempre', async () => {
    show('/ranking');
    const table = await screen.findByRole('table');
    fireEvent.click(within(table).getAllByRole('button', { name: 'Ver el perfil de Ana' })[0]);
    const card = await screen.findByRole('dialog', { name: 'Perfil de Ana' });
    expect(await within(card).findByText('1.º')).toBeInTheDocument();
    expect(within(card).getByText('Puntos').parentElement).toHaveTextContent('3');
    expect(within(card).getByText('En total').parentElement).toHaveTextContent('10');
  });

  it('desde el ranking se abre el cromo de cada jugador', async () => {
    show('/ranking');
    const table = await screen.findByRole('table');
    fireEvent.click(within(table).getAllByRole('button', { name: 'Ver el perfil de Ana' })[0]);
    const card = await screen.findByRole('dialog', { name: 'Perfil de Ana' });
    expect(await within(card).findByText('Su némesis')).toBeInTheDocument();
    expect(within(card).getByText('Su víctima')).toBeInTheDocument();
    expect(within(card).getByText('Su juego')).toBeInTheDocument();
    expect(within(card).queryByText(/elo/i)).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: /Bea/ }));
    expect(await screen.findByRole('dialog', { name: 'Perfil de Bea' })).toBeInTheDocument();
  });

  it('el cromo de quien va empatado dice el mismo puesto que el ranking', async () => {
    const [ana, , bea] = standings.rows;
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.includes('/standings')
        ? { ...standings, rows: [ana, { ...ana, playerId: bea.playerId, name: 'Bea' }] }
        : fakeServer(path, options as { method?: string }),
    );
    show('/ranking');
    const table = await screen.findByRole('table');
    fireEvent.click(within(table).getAllByRole('button', { name: 'Ver el perfil de Bea' })[0]);
    const card = await screen.findByRole('dialog', { name: 'Perfil de Bea' });
    expect(await within(card).findByText('1.º')).toBeInTheDocument();
  });

  it('ranking vacío', async () => {
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.includes('/standings')
        ? { ...standings, rows: [], games: [] }
        : fakeServer(path, options as { method?: string }),
    );
    show('/ranking');
    expect(await screen.findByText('Sin ranking todavía')).toBeInTheDocument();
  });

  it('historial por noches, compartir y cargar anteriores', async () => {
    show('/historico');
    expect(await screen.findByRole('heading', { name: 'Noche de Catan' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Torneo suizo' })).toHaveAttribute(
      'href',
      '/torneo?n=1',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Compartir la noche' }));
    expect(shareResult).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ver quedadas anteriores' }));
    await waitFor(() => expect(sent('GET', 'cursor=c2')).toBeDefined());
  });

  it('si las quedadas anteriores no cargan, lo dice y se reintenta', async () => {
    let fails = true;
    vi.mocked(request).mockImplementation(async (path, options) => {
      if (path.includes('cursor') && fails) throw new ApiError(429, 'Demasiadas peticiones');
      return fakeServer(path, options as { method?: string });
    });
    show('/historico');
    fireEvent.click(await screen.findByRole('button', { name: 'Ver quedadas anteriores' }));
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    fails = false;
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getAllByText('Chinchón').length).toBeGreaterThan(2));
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('eliminatoria a medias: quienes van igual comparten puesto', async () => {
    const [row] = tournament().table;
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.endsWith('/tournament')
        ? tournament({
            format: 'KNOCKOUT',
            table: [
              row,
              { ...row, playerId: 12, name: 'Bea', scoreDiff: -9 },
              { ...row, playerId: 13, name: 'Carlos', points: 0, wins: 0, eliminated: true },
            ],
          })
        : fakeServer(path, options as { method?: string }),
    );
    show('/torneo?n=1');
    const table = await screen.findByRole('table');
    const places = within(table)
      .getAllByRole('rowheader')
      .map((cell) => cell.textContent?.match(/\d/)?.[0]);
    expect(places).toEqual(['1', '1', '3']);
  });

  it('torneo: clasificación, rondas y emparejar la siguiente', async () => {
    show('/torneo?n=1');
    expect(await screen.findByRole('heading', { name: 'Torneo de Magic' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ronda 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Emparejar la ronda 2' }));
    expect(await screen.findByText(/^Falta.* para la ronda/)).toBeInTheDocument();
    expect(sent('POST', '/tournament/next?round=2')).toBeDefined();
  });

  it('eliminatoria empatada: lleva a corregir el resultado en vez de dejar emparejar', async () => {
    const tie = summary({ tournamentRound: 1, status: 'FINISHED' });
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.endsWith('/tournament')
        ? tournament({
            format: 'KNOCKOUT',
            matches: [{ ...tie, sides: tie.sides.map((side) => ({ ...side, placement: 1 })) }],
          })
        : fakeServer(path, options as { method?: string }),
    );
    show('/torneo?n=1');
    expect(await screen.findByText(/han empatado/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Corregir resultado' })).toHaveAttribute(
      'href',
      `/partida?m=${tie.id}`,
    );
    expect(screen.queryByRole('button', { name: /Emparejar/ })).not.toBeInTheDocument();
  });

  it('eliminatoria empatada de otro día: quien ni la juega ni organiza no ve corregir', async () => {
    const tie = summary({ tournamentRound: 1, status: 'FINISHED' });
    state.league = league({ admin: false, myPlayerId: 99, tonight: null });
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.endsWith('/tournament')
        ? tournament({
            format: 'KNOCKOUT',
            matches: [{ ...tie, sides: tie.sides.map((side) => ({ ...side, placement: 1 })) }],
          })
        : fakeServer(path, options as { method?: string }),
    );
    show('/torneo?n=1');
    expect(await screen.findByText(/han empatado/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Corregir resultado' })).not.toBeInTheDocument();
  });

  it.each([
    ['sin canal, el torneo abierto se vuelve a pedir solo', false, false, 2],
    ['con el canal abierto no se pide de más', true, false, 1],
    ['terminado, ya no se pide', false, true, 1],
  ])('%s', async (_, connected, over, times) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setSocketConnected(connected);
    try {
      vi.mocked(request).mockImplementation(async (path, options) => {
        const answer = fakeServer(path, options as { method?: string });
        return path.endsWith('/tournament') ? tournament({ finished: over }) : answer;
      });
      show('/torneo?n=1');
      await screen.findByRole('heading', { name: 'Torneo de Magic' });
      await act(() => vi.advanceTimersByTimeAsync(LIVE_OFFLINE_POLL_MS + 1000));
      expect(calls.filter((call) => call.path.endsWith('/tournament'))).toHaveLength(times);
    } finally {
      setSocketConnected(false);
      vi.useRealTimers();
    }
  });

  it('torneo terminado dice quién gana', async () => {
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.endsWith('/tournament')
        ? tournament({ finished: true, format: 'KNOCKOUT' })
        : fakeServer(path, options as { method?: string }),
    );
    show('/torneo?n=1');
    expect(await screen.findByText('Gana Ana')).toBeInTheDocument();
  });

  it('liguilla empatada en todo: ganan todos y comparten puesto', async () => {
    const [row] = tournament().table;
    vi.mocked(request).mockImplementation(async (path, options) =>
      path.endsWith('/tournament')
        ? tournament({
            finished: true,
            format: 'LEAGUE',
            table: [
              row,
              { ...row, playerId: 12, name: 'Bea' },
              { ...row, playerId: 13, scoreDiff: -9 },
            ],
          })
        : fakeServer(path, options as { method?: string }),
    );
    show('/torneo?n=1');
    expect(await screen.findByText('Ganan Ana y Bea')).toBeInTheDocument();
  });
});

describe('lo elegido y sin empezar sigue ahí al volver', () => {
  beforeEach(() => useAppStore.setState({ userId: '7' }));
  afterEach(() => {
    clearAllDrafts();
    useAppStore.setState({ userId: '' });
  });
  const pressed = (name: string) =>
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');

  it('nueva partida: juego, jugadores y equipos; al empezar se olvida', async () => {
    const first = show('/partida');
    fireEvent.click(await screen.findByRole('radio', { name: 'Mus' }));
    fireEvent.click(screen.getByRole('button', { name: 'Carlos' }));
    fireEvent.change(screen.getByLabelText('Nombre del equipo 1'), { target: { value: 'Rojos' } });
    first.unmount();
    const second = show('/partida');
    expect(await screen.findByRole('radio', { name: 'Mus' })).toBeChecked();
    pressed('Carlos');
    expect(screen.getByLabelText('Nombre del equipo 1')).toHaveValue('Rojos');
    fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
    expect(await screen.findByRole('heading', { name: 'Chinchón' })).toBeInTheDocument();
    second.unmount();
    show('/partida');
    expect(await screen.findByRole('radio', { name: 'Chinchón' })).toBeChecked();
  });

  it('nueva partida: si se ha jugado otra partida, la gente es la de esa, y el juego el elegido', async () => {
    const open = async (names: string[]) => {
      const page = show('/partida');
      expect(await screen.findByRole('radio', { name: 'Mus' })).toBeInTheDocument();
      const faces = within(screen.getByRole('group', { name: 'Jugadores' }));
      expect(faces.getAllByRole('button', { pressed: true }).map((one) => one.ariaLabel)).toEqual(
        names,
      );
      return page;
    };
    const play = (id: number, ...ids: number[]) => {
      const { tonight } = state.league;
      const sides = ids.map((one) => ({ ...summary().sides[0], playerIds: [one] }));
      const matches = [...tonight!.matches, summary({ id, sides })];
      state.league = { ...state.league, tonight: { ...tonight!, matches } };
    };
    // Solo se toca el juego: la gente no se ha elegido.
    const first = await open(['Ana', 'Bea']);
    fireEvent.click(screen.getByRole('radio', { name: 'Mus' }));
    first.unmount();
    play(601, 12, 13);
    const second = await open(['Bea', 'Carlos']);
    expect(screen.getByRole('radio', { name: 'Mus' })).toBeChecked();
    expect(screen.getByText('Los de la última partida')).toBeInTheDocument();
    // Elegida a mano, dura hasta la siguiente partida.
    fireEvent.click(screen.getByRole('button', { name: 'Ana' }));
    second.unmount();
    (await open(['Ana', 'Bea', 'Carlos'])).unmount();
    play(602, 11, 13);
    await open(['Ana', 'Carlos']);
  });

  it('nueva partida: si borran el juego elegido, dice que hay que elegir otro', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setSocketConnected(false);
    show('/partida');
    fireEvent.click(await screen.findByRole('radio', { name: 'Mus' }));
    state.league = league({ games: [league().games[0]] });
    await act(() => vi.advanceTimersByTimeAsync(LIVE_OFFLINE_POLL_MS));
    expect(await screen.findByText(/elige otro/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Chinchón' }));
    expect(screen.queryByText(/elige otro/)).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('nueva partida: si cambia quién viene, salen los que vienen', async () => {
    const coming = (...ids: number[]) => {
      const attendance = ids.map((playerId) => ({ playerId, answer: 'YES' as const }));
      const { tonight } = league();
      state.league = league({ tonight: { ...tonight!, matches: [], attendance } });
    };
    coming(11, 12);
    const first = show('/partida');
    fireEvent.click(await screen.findByRole('button', { name: 'Bea' }));
    first.unmount();
    coming(11, 12, 13);
    show('/partida');
    expect(await screen.findByText('Los que vienen')).toBeInTheDocument();
    pressed('Bea');
    pressed('Carlos');
  });

  /** Otro juega una partida del segundo juego, que pasa a ser el último jugado. */
  const playSecond = () => {
    const { games, tonight } = state.league;
    const matches = [...tonight!.matches, summary({ id: 700 + tonight!.matches.length })];
    state.league = {
      ...state.league,
      games: [games[1], games[0], ...games.slice(2)],
      tonight: { ...tonight!, matches },
    };
  };

  it('nueva partida: el juego que nadie ha elegido no se recuerda; con datos escritos, sí', async () => {
    const field = { key: 'mapa', label: 'Mapa', scope: 'MATCH' as const, type: 'TEXT' as const };
    const games = [...state.league.games];
    const maps = { ...games[0].rules, fields: [field] };
    state.league = { ...state.league, games: [{ ...games[0], rules: maps }, ...games.slice(1)] };
    const [usual, other] = state.league.games.map(({ name }) => name);
    const first = show('/partida');
    fireEvent.click(await screen.findByRole('button', { name: 'Carlos' }));
    first.unmount();
    playSecond();
    const second = show('/partida');
    expect(await screen.findByRole('radio', { name: other })).toBeChecked();
    second.unmount();
    playSecond();
    const third = show('/partida');
    expect(await screen.findByRole('radio', { name: usual })).toBeChecked();
    fireEvent.change(screen.getByLabelText('Mapa'), { target: { value: 'Europa' } });
    third.unmount();
    playSecond();
    show('/partida');
    expect(await screen.findByRole('radio', { name: usual })).toBeChecked();
    expect(screen.getByLabelText('Mapa')).toHaveValue('Europa');
  });

  it('nueva partida: vuelve el juego que estaba a la vista al tocarlo o al marcar gente', async () => {
    const [usual, other] = state.league.games.map(({ name }) => name);
    const first = show('/partida');
    fireEvent.click(await screen.findByRole('radio', { name: other }));
    fireEvent.click(screen.getByRole('radio', { name: usual }));
    first.unmount();
    playSecond();
    const second = show('/partida');
    expect(await screen.findByRole('radio', { name: usual })).toBeChecked();
    second.unmount();
    localStorage.clear();

    // Otro empieza una partida con la pantalla abierta, y después se marca a alguien.
    const third = show('/partida');
    expect(await screen.findByRole('radio', { name: other })).toBeChecked();
    playSecond();
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(screen.getAllByRole('radio')[0]).toHaveAccessibleName(usual));
    fireEvent.click(screen.getByRole('button', { name: 'Carlos' }));
    third.unmount();
    show('/partida');
    expect(await screen.findByRole('radio', { name: other })).toBeChecked();
    pressed('Carlos');
  });

  it('nueva partida: la gente elegida después de un cambio ajeno, con la pantalla abierta, sigue al volver', async () => {
    const coming = (...ids: number[]) => {
      const attendance = ids.map((playerId) => ({ playerId, answer: 'YES' as const }));
      const { tonight } = league();
      state.league = league({ tonight: { ...tonight!, matches: [], attendance } });
    };
    coming(11, 12);
    const first = show('/partida');
    expect(await screen.findByText('Los que vienen')).toBeInTheDocument();
    coming(11);
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(screen.queryByText('Los que vienen')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Carlos' }));
    first.unmount();
    show('/partida');
    await screen.findByRole('button', { name: 'Carlos' });
    pressed('Bea');
    pressed('Carlos');
    expect(screen.queryByText('Los que vienen')).not.toBeInTheDocument();
  });

  it('nueva partida: sin el juego ni la gente que ya no están', async () => {
    const first = show('/partida');
    fireEvent.click(await screen.findByRole('radio', { name: 'Mus' }));
    fireEvent.click(screen.getByRole('button', { name: 'Carlos' }));
    first.unmount();
    const { games, players } = league();
    state.league = league({ games: [games[0]], players: players.filter(({ id }) => id !== 13) });
    show('/partida');
    expect(await screen.findByRole('radio', { name: 'Chinchón' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
    await waitFor(() => expect(sent('POST', '/board/9/matches')).toBeDefined());
    expect(sent('POST', '/board/9/matches')?.json).toMatchObject({
      gameId: 301,
      sides: [[11], [12]],
    });
  });

  it('torneo: el formulario vuelve abierto, sin quien ya no está; cancelado, no', async () => {
    const people = [...league().players, { ...league().players[2], id: 14, name: 'Dani' }];
    state.league = league({ players: people });
    const first = show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar un torneo hoy' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Eliminatoria' }));
    chooseOption(getSelectMenu('Juego'), '301');
    for (const name of ['Ana', 'Bea', 'Dani'])
      fireEvent.click(
        within(screen.getByRole('group', { name: 'Jugadores del torneo' })).getByRole('button', {
          name,
        }),
      );
    first.unmount();
    state.league = league();
    const second = show('/liga-juegos');
    const format = await screen.findByRole('radio', { name: 'Eliminatoria' });
    expect(format).toBeChecked();
    expect(format).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'Emparejar la primera ronda' })).toBeDisabled();
    const group = screen.getByRole('group', { name: 'Jugadores del torneo' });
    fireEvent.click(within(group).getByRole('button', { name: 'Carlos' }));
    expect(screen.getByRole('button', { name: 'Emparejar la primera ronda' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    second.unmount();
    show('/liga-juegos');
    expect(
      await screen.findByRole('button', { name: 'Empezar un torneo hoy' }),
    ).toBeInTheDocument();
  });

  it('lo de otra noche ya no se pone', async () => {
    writeDraft('boardtournament', '9', '7', {
      day: '2020-01-01',
      value: { format: 'LEAGUE', gameId: 301, players: [11] },
    });
    show('/liga-juegos');
    expect(
      await screen.findByRole('button', { name: 'Empezar un torneo hoy' }),
    ).toBeInTheDocument();
  });
});

describe('Ajustes de la liga', () => {
  it('jugadores: renombrar, juntar, quitar y añadir', async () => {
    state.league = league({
      players: [
        ...league().players,
        { id: 14, name: 'Dani', linked: false, me: false, matches: 0 },
      ],
    });
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Dani' }));
    fireEvent.change(screen.getByLabelText('Nuevo nombre de Dani'), {
      target: { value: 'Daniel' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar nombre' }));
    await waitFor(() => expect(sent('PUT', '/players/14')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Dani' }));
    chooseOption(getSelectMenu('Juntar con'), '12');
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Juntar' }));
    await waitFor(() =>
      expect(confirmAction).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: '¿Juntar a Dani con Bea?' }),
      ),
    );
    expect(sent('POST', '/players/14/merge')).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Juntar' }));
    await waitFor(() => expect(sent('POST', '/players/14/merge')).toBeDefined());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bea' })).toHaveFocus());

    fireEvent.click(screen.getByRole('button', { name: 'Dani' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar a Dani' }));
    await waitFor(() => expect(sent('DELETE', '/players/14')).toBeDefined());

    fireEvent.change(screen.getByLabelText('Nombre del jugador nuevo'), {
      target: { value: 'Eva' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }));
    await waitFor(() => expect(sent('POST', '/board/9/players')).toBeDefined());
  });

  it('«Juntar con» no ofrece a otra persona con cuenta', async () => {
    state.league = league({
      players: league().players.map((player) => ({ ...player, linked: player.id !== 13 })),
    });
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Ana' }));
    fireEvent.click(getSelectMenu('Juntar con'));
    expect(
      screen.getAllByRole('menuitemradio', { hidden: true }).map((item) => item.textContent),
    ).toEqual(['Carlos']);
  });

  it('sin jugador propio: «Soy yo»', async () => {
    state.league = league({ myPlayerId: null, canSayWho: true });
    show('/liga-juegos');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Soy yo' }))[0]);
    await waitFor(() => expect(sent('PUT', '/board/9/me')).toBeDefined());
  });

  it('quien acaba de entrar puede decir que ya estaba apuntado, o que es nuevo', async () => {
    state.league = league({ admin: false, canSayWho: true });
    show('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Soy nuevo' }));
    await waitFor(() => expect(sent('PUT', '/board/9/me')).toBeDefined());
    fireEvent.click(await screen.findByRole('button', { name: 'Soy Bea' }));
  });

  it('si el servidor no lo pregunta, no sale ni en Inicio ni en Liga', async () => {
    state.league = league({ admin: false, canSayWho: false });
    show('/').unmount();
    show('/liga-juegos');
    await screen.findByText('Bea');
    expect(screen.queryByRole('button', { name: 'Soy yo' })).not.toBeInTheDocument();
  });

  it('juegos: cambiar las reglas, borrar y añadir del catálogo', async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Chinchón' }));
    expect(screen.getByText(/3 al primero y 1 al segundo/)).toBeInTheDocument();
    chooseOption(getSelectMenu('Gana'), 'HIGH');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(sent('PUT', '/games/301')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Chinchón' }));
    fireEvent.click(screen.getByRole('button', { name: 'Borrar juego' }));
    await waitFor(() => expect(sent('DELETE', '/games/301')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Añadir juego' }));
    fireEvent.click(await screen.findByText('Eurogames'));
    fireEvent.click(await screen.findByRole('button', { name: /^Catán/ }));
    await waitFor(() => expect(sent('POST', '/board/9/games')).toBeDefined());
  });

  it('con cambios en un juego, abrir otro, «Cancelar» o «Atrás» preguntan antes de perderlos', async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Chinchón' }));
    vi.mocked(confirmAction).mockClear();
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Lo mío' } });
    const leaving = expect.objectContaining({ title: '¿Salir sin guardar?' });
    vi.mocked(confirmAction).mockResolvedValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Mus' }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(2));
    act(() => window.history.back());
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(3));
    expect(confirmAction).toHaveBeenLastCalledWith(leaving);
    expect(screen.getByLabelText('Nombre')).toHaveValue('Lo mío');
    expect(unsavedChangesMessage(useUnsavedChangesStore.getState())).not.toBeNull();

    vi.mocked(confirmAction).mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Mus' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue('Mus'));
    // Sin cambios, se cierra sin preguntar.
    vi.mocked(confirmAction).mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument());
    expect(confirmAction).not.toHaveBeenCalled();
  });

  it('con un juego nuevo a medias, abrir otro pregunta una vez y deja solo ese', async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Añadir juego' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Crear juego propio' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Zorro' } });
    vi.mocked(confirmAction).mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Mus' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue('Mus'));
    fireEvent.click(screen.getByRole('button', { name: 'Chinchón' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue('Chinchón'));
    expect(confirmAction).toHaveBeenCalledTimes(1);
  });

  it('lo que la manera de apuntar elegida no usa no se guarda', async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Chinchón' }));
    fireEvent.click(screen.getByRole('radio', { name: /^Resultado final/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(sent('PUT', '/games/301')).toBeDefined());
    expect(sent('PUT', '/games/301')?.json).toMatchObject({
      rules: { target: null, atTarget: null, direction: 'LOW' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Mus' }));
    fireEvent.click(await screen.findByRole('radio', { name: /^Cooperativo/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(sent('PUT', '/games/302')).toBeDefined());
    expect(sent('PUT', '/games/302')?.json).toMatchObject({
      rules: { teams: null, target: null, setPoints: null },
    });
  });

  it('dos editan el mismo juego: se avisa y no se pisa sin decirlo', async () => {
    const [game, mus] = league().games;
    state.league = league({ games: [{ ...game, version: 1 }, mus] });
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Chinchón' }));
    expect(screen.getByText('Lo que cambies vale para las partidas nuevas.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Lo mío' } });
    vi.mocked(request).mockImplementation(async (path, options) => {
      const { method, json } = (options ?? {}) as { method?: string; json?: object };
      if (method === 'PUT' && !(json && 'expectedVersion' in json && json.expectedVersion === 2)) {
        state.league = league({ games: [{ ...game, name: 'Lo suyo', version: 2 }, mus] });
        calls.push({ method, path, json });
        throw new ApiError(409, 'Alguien ha cambiado este juego a la vez');
      }
      return fakeServer(path, { method, json });
    });
    const asked = expect.objectContaining({
      title: 'Otro ha cambiado este juego',
      message: 'Ahora está así: Lo suyo',
    });
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(confirmAction).toHaveBeenLastCalledWith(asked));
    const puts = () => calls.filter((call) => call.method === 'PUT').map((call) => call.json);
    expect(puts()).toEqual([expect.objectContaining({ expectedVersion: 1 })]);
    expect(screen.getByLabelText('Nombre')).toHaveValue('Lo mío');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(puts()[2]).toMatchObject({ expectedVersion: 2, name: 'Lo mío' }));
  });

  it('si lo guardado ya es lo que se manda (respuesta perdida), se da por guardado sin preguntar', async () => {
    const [game, mus] = league().games;
    state.league = league({ games: [{ ...game, version: 1 }, mus] });
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Chinchón' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Lo mío' } });
    vi.mocked(confirmAction).mockClear();
    vi.mocked(request).mockImplementation(async (path, options) => {
      const { method, json } = (options ?? {}) as { method?: string; json?: object };
      if (method !== 'PUT') return fakeServer(path, { method, json });
      // Como lo devuelve el servidor: con todas las reglas, también las que no se dijeron.
      const saved = {
        ...game,
        name: 'Lo mío',
        version: 2,
        rules: { teams: null, mode: null, start: null, fields: [], ...game.rules },
      };
      state.league = league({ games: [saved, mus] });
      throw new ApiError(409, 'Alguien ha cambiado este juego a la vez');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Lo mío' })).toBeInTheDocument();
    expect(confirmAction).not.toHaveBeenCalled();
  });

  it('si otro ha cambiado los datos extra, el aviso los nombra', async () => {
    const [game, mus] = league().games;
    const color = { key: 'color', label: 'Color', scope: 'PLAYER', type: 'TEXT' } as const;
    const mazo = { ...color, key: 'mazo', label: 'Mazo' };
    const withFields = (version: number, fields: BoardField[]) =>
      league({ games: [{ ...game, version, rules: { ...game.rules, fields } }, mus] });
    state.league = withFields(1, [color]);
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Chinchón' }));
    vi.mocked(request).mockImplementation(async (path, options) => {
      const { method, json } = (options ?? {}) as { method?: string; json?: object };
      if (method !== 'PUT') return fakeServer(path, { method, json });
      state.league = withFields(2, [{ ...color, type: 'CHOICE', options: ['Rojo'] }, mazo]);
      throw new ApiError(409, 'Alguien ha cambiado este juego a la vez');
    });
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(confirmAction).toHaveBeenLastCalledWith(
        expect.objectContaining({
          details: expect.arrayContaining(['Datos extra: Color (cambiado), Mazo']),
        }),
      ),
    );
  });

  it('buscar un juego que la liga ya tiene lo dice, y no lleva a crearlo', async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Añadir juego' }));
    const search = await screen.findByLabelText('Buscar juego');
    fireEvent.change(search, { target: { value: 'chinchon' } });
    expect(await screen.findByText('La liga ya tiene Chinchón.')).toBeInTheDocument();
    expect(screen.queryByText(/No está en el catálogo/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Crear/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Añadir juego' })).toHaveFocus();
  });

  it('quedadas: programar y quitar', async () => {
    show('/liga-juegos');
    fireEvent.change(await screen.findByLabelText('Día'), { target: { value: '2026-12-18' } });
    fireEvent.change(screen.getByLabelText('Nombre (opcional)'), { target: { value: 'Navidad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar' }));
    await waitFor(() => expect(sent('POST', '/board/9/nights')).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
    await waitFor(() => expect(sent('DELETE', '/nights/2')).toBeDefined());
  });

  it('un miembro no ve quitar la quedada de otro ni un lápiz en jugadores ajenos', async () => {
    const base = league();
    state.league = league({
      admin: false,
      upcoming: base.upcoming.map((item) => ({ ...item, canDelete: false })),
    });
    show('/liga-juegos');
    expect(await screen.findByRole('button', { name: 'Ana' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bea' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quitar' })).not.toBeInTheDocument();
  });

  it('con torneo hoy, dice que solo cabe uno al día', async () => {
    const base = league();
    state.league = league({ tonight: { ...base.tonight!, format: 'SWISS' } });
    show('/liga-juegos');
    expect(await screen.findByText(/Solo cabe uno al día/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Empezar un torneo/ })).not.toBeInTheDocument();
  });

  it('torneo: formato, juego y jugadores', async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar un torneo hoy' }));
    expect(screen.getByRole('radio', { name: 'Suizo' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Suizo' }), { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Liguilla' })).toHaveFocus();
    expect(screen.getByText('Todos contra todos.')).toBeInTheDocument();
    chooseOption(getSelectMenu('Juego'), '301');
    const group = screen.getByRole('group', { name: 'Jugadores del torneo' });
    for (const name of ['Ana', 'Bea', 'Carlos'])
      fireEvent.click(within(group).getByRole('button', { name }));
    fireEvent.click(within(group).getByRole('button', { name: 'Carlos' }));
    expect(screen.getByText('Hacen falta al menos 3 jugadores.')).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('button', { name: 'Carlos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Emparejar la primera ronda' }));
    await waitFor(() => expect(sent('POST', '/board/9/tournaments')).toBeDefined());
    expect(await screen.findByRole('heading', { name: 'Torneo de Magic' })).toBeInTheDocument();
  });

  it('torneo: con la red lenta no se vuelve a poder emparejar antes de cambiar de pantalla', async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar un torneo hoy' }));
    chooseOption(getSelectMenu('Juego'), '301');
    const group = screen.getByRole('group', { name: 'Jugadores del torneo' });
    for (const name of ['Ana', 'Bea', 'Carlos'])
      fireEvent.click(within(group).getByRole('button', { name }));
    // Lo de volver a pedir la liga no contesta nunca.
    vi.mocked(request).mockImplementation(async (path, options) =>
      path === '/board/9'
        ? new Promise(() => undefined)
        : fakeServer(path, options as { method?: string; json?: unknown }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Emparejar la primera ronda' }));
    expect(await screen.findByRole('heading', { name: 'Torneo de Magic' })).toBeInTheDocument();
  });

  it('torneo: si otro lo empieza a la vez, lleva al suyo en vez de dejar un error', async () => {
    show('/liga-juegos');
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar un torneo hoy' }));
    chooseOption(getSelectMenu('Juego'), '301');
    for (const name of ['Ana', 'Bea', 'Carlos'])
      fireEvent.click(
        within(screen.getByRole('group', { name: 'Jugadores del torneo' })).getByRole('button', {
          name,
        }),
      );
    vi.mocked(request).mockImplementation(async (path, options) => {
      if (path === '/board/9/tournaments') {
        state.league = league({ tonight: { ...league().tonight!, format: 'SWISS' } });
        throw new ApiError(409, 'Hoy ya hay un torneo: solo cabe uno al día');
      }
      return fakeServer(path, options as { method?: string; json?: unknown });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Emparejar la primera ronda' }));
    expect(await screen.findByRole('heading', { name: 'Torneo de Magic' })).toBeInTheDocument();
  });

  it('sin juegos, el torneo dice qué falta', async () => {
    state.league = league({ games: [], tonight: null });
    show('/liga-juegos');
    const start = await screen.findByRole('button', { name: 'Empezar un torneo hoy' });
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription('Añade antes un juego.');
  });

  it('los ajustes no repiten borrar ni salir: se hace desde Administrar y Mis ligas', async () => {
    show('/liga-juegos');
    expect(await screen.findByRole('heading', { name: /Jugadores/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Borrar la liga|Salir de la liga/ })).toBeNull();
  });
});
