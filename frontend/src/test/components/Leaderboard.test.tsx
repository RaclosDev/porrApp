import { appState } from '../context/leagueDataMock';
import { appStateWith, group, participantScore } from '../context/fixtures';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Leaderboard from '../../pages/Leaderboard';
import { game } from '../fixtures';
import { getSelectMenu, chooseOption } from '../selectMenu';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

describe('Leaderboard Component', () => {
  const sampleLeaderboard = [
    {
      id: 1,
      userId: 10,
      name: 'Carlos',
      predictionName: 'Porra 1',
      total: 25,
      matchPoints: 25,
      r1: 0,
      r32: 0,
      r16: 0,
      qf: 0,
      sf: 0,
      finals: 0,
      scorer: 0,
      pending: false,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('alinea exactamente los encabezados y celdas en modalidad MATCH_DAY', () => {
    appState.mockReturnValue(
      appStateWith({
        leaderboardData: sampleLeaderboard.map(participantScore),
        loading: false,
        activeGroupName: 'Liga Santander',
        activeGroupId: '1',
        activeGroupPichichi: false,
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        activeGroupAdminId: 1,
        userId: '10',
        userName: 'Carlos',
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    const headers = screen.getAllByRole('columnheader');
    expect(
      screen.queryByRole('tablist', { name: 'Vista de la clasificación' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Compartir clasificación' })).toBeVisible();
    expect(headers.map((h) => h.textContent?.replace(/[▼▲\s]/g, ''))).toEqual([
      'Pos',
      'Participante',
      'Total',
      'Jorn.',
    ]);

    const row = screen.getByRole('row', { name: /Carlos/ });
    const cells = row.querySelectorAll('td');
    expect(cells.length).toBe(headers.length);
  });

  it('con partidos en juego lo dice, salvo en ligas que eligen partidos o mirando otra jornada', () => {
    const live = {
      ...game({ home: 'Betis', away: 'Getafe', finished: false }),
      status: 'LIVE',
      home_score: 1,
      away_score: 0,
    };
    const show = (over: object) => {
      appState.mockReturnValue(
        appStateWith({
          activeGroupId: '1',
          leaderboardData: sampleLeaderboard.map(participantScore),
          activeGroupPoolFormat: 'MATCH_DAY',
          leagueKind: 'matchday',
          matchRadar: { live: [live], last: [], next: [] },
          loading: false,
          ...over,
        }),
      );
      const view = render(
        <MemoryRouter>
          <Leaderboard />
        </MemoryRouter>,
      );
      const shown = screen.queryByText('En directo') !== null;
      view.unmount();
      return shown;
    };
    expect(show({})).toBe(true);
    expect(show({ activeGroupPicksMatches: true })).toBe(false);
    expect(show({ activeGroupMultiCompetition: true })).toBe(false);
    expect(
      show({ matchRadar: { live: [{ ...live, status: 'SCHEDULED' }], last: [], next: [] } }),
    ).toBe(false);
  });

  it('en una liga larga, tu fila sale también encima de la tabla y lleva hasta ella', () => {
    const rows = Array.from({ length: 14 }, (_, i) =>
      participantScore({ id: i + 1, userId: i + 1, name: `Persona ${i + 1}`, total: 200 - i }),
    );
    const show = (userId: string) => {
      appState.mockReturnValue(
        appStateWith({
          activeGroupId: '1',
          leaderboardData: rows,
          leagueKind: 'matchday',
          userId,
          loading: false,
        }),
      );
      return render(
        <MemoryRouter>
          <Leaderboard />
        </MemoryRouter>,
      );
    };
    const near = show('10');
    expect(screen.queryByRole('button', { name: /Ir a tu fila/ })).not.toBeInTheDocument();
    near.unmount();

    const { container } = show('12');
    const scroll = vi.fn();
    const own = container.querySelector<HTMLElement>('tr.is-me')!;
    own.scrollIntoView = scroll;
    fireEvent.click(screen.getByRole('button', { name: 'Ir a tu fila: 12.º, 189 pts' }));
    expect(scroll).toHaveBeenCalled();
  });

  it('incluye los tres primeros como cromos en la imagen y deja el resto en la lista', () => {
    const leaderboard = [
      participantScore({ id: 1, userId: 10, name: 'Carlos', total: 150 }),
      participantScore({ id: 2, userId: 20, name: 'Elena', total: 120 }),
      participantScore({ id: 3, userId: 30, name: 'Jokin', total: 100 }),
      participantScore({ id: 4, userId: 40, name: 'Marta', total: 40 }),
    ];
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '1',
        leaderboardData: leaderboard,
        activeGroupPoolFormat: 'FULL_BRACKET',
        activeGroupName: 'Liga Santander',
        loading: false,
      }),
    );

    const { container } = render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    const shareImage = container.querySelector('#share-image-template');
    const stickers = Array.from(shareImage?.querySelectorAll('.share-image-podium-card') ?? []);
    const remainingRows = shareImage?.querySelectorAll('.share-image-ranking-row');

    expect(stickers).toHaveLength(3);
    expect(stickers.map((sticker) => sticker.textContent)).toEqual([
      expect.stringContaining('Carlos'),
      expect.stringContaining('Elena'),
      expect.stringContaining('Jokin'),
    ]);
    expect(remainingRows).toHaveLength(1);
    expect(remainingRows?.[0]).toHaveTextContent('Marta');
  });

  it('agrupa los empates del podio de jornadas como en la vista móvil', () => {
    const leaderboard = [
      participantScore({ id: 1, userId: 10, name: 'Carlos', total: 150 }),
      participantScore({ id: 2, userId: 20, name: 'Elena', total: 120 }),
      participantScore({ id: 3, userId: 30, name: 'Jokin', total: 120 }),
      participantScore({ id: 4, userId: 40, name: 'Marta', total: 80 }),
      participantScore({ id: 5, userId: 50, name: 'Pablo', total: 40 }),
    ];
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '1',
        leaderboardData: leaderboard,
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        activeGroupName: 'Liga Santander',
        loading: false,
      }),
    );

    const { container } = render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    const shareImage = container.querySelector('#share-image-template');
    const stickers = shareImage?.querySelectorAll('.share-image-podium-card');

    expect(stickers).toHaveLength(3);
    expect(stickers?.[1]).toHaveTextContent('Empate');
    expect(stickers?.[1]).toHaveTextContent('Elena · Jokin');
    expect(shareImage?.querySelectorAll('.share-image-ranking-row')).toHaveLength(1);
    expect(shareImage?.querySelector('.share-image-ranking-row')).toHaveTextContent('Pablo');
  });

  it('en la NFL habla de la semana actual', () => {
    appState.mockReturnValue(
      appStateWith({
        leaderboardData: sampleLeaderboard.map(participantScore),
        leaderboardMatchdays: [
          {
            date: null,
            label: 'Semana 9',
            current: true,
            finished: false,
            matchCount: 15,
            pointsByPrediction: {},
          },
        ],
        loading: false,
        activeGroupName: 'NFL Pick em',
        activeGroupId: '1',
        activeGroupPichichi: false,
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        activeGroupAdminId: 1,
        userId: '10',
        userName: 'Carlos',
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    expect(getSelectMenu('Seleccionar semana')).toHaveTextContent('Semana 9 · actual');
  });

  it('muestra la jornada actual y permite navegar por las jornadas', () => {
    appState.mockReturnValue(
      appStateWith({
        leaderboardData: sampleLeaderboard.map(participantScore),
        leaderboardMatchdays: [
          {
            date: null,
            label: 'Jornada 1',
            current: false,
            finished: true,
            matchCount: 2,
            pointsByPrediction: { 1: 3 },
          },
          {
            date: null,
            label: 'Jornada 2',
            current: true,
            finished: false,
            matchCount: 2,
            pointsByPrediction: { 1: 4 },
          },
        ],
        loading: false,
        activeGroupName: 'Liga Santander',
        activeGroupId: '1',
        activeGroupPichichi: false,
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        activeGroupAdminId: 1,
        userId: '10',
        userName: 'Carlos',
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    const select = getSelectMenu('Seleccionar jornada');
    expect(select).toHaveAttribute('data-value', 'Jornada 2');
    expect(select).toHaveTextContent('Jornada 2 · actual');

    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent?.replace(/[▼▲\s]/g, ''))).toEqual([
      'Pos',
      'Participante',
      'Total',
      'J2',
    ]);

    const row = screen.getByRole('row', { name: /Carlos/ });
    expect(row.querySelectorAll('td')[3]).toHaveTextContent('4');

    chooseOption(select, 'Jornada 1');

    expect(select).toHaveAttribute('data-value', 'Jornada 1');
    expect(row.querySelectorAll('td')[3]).toHaveTextContent('3');
    expect(select).toHaveTextContent('Jornada 1');
    expect(screen.getByRole('button', { name: 'Jornada anterior' })).toBeDisabled();
  });

  it('el aviso de fin de jornada abre su liga y esa jornada', () => {
    const changeGroup = vi.fn();
    appState.mockReturnValue(
      appStateWith({
        leaderboardData: sampleLeaderboard.map(participantScore),
        leaderboardMatchdays: [
          {
            date: null,
            label: 'Jornada 1',
            current: false,
            finished: true,
            matchCount: 2,
            pointsByPrediction: { 1: 3 },
          },
          {
            date: null,
            label: 'Jornada 2',
            current: true,
            finished: false,
            matchCount: 2,
            pointsByPrediction: { 1: 4 },
          },
        ],
        loading: false,
        activeGroupName: 'Liga Santander',
        activeGroupId: '1',
        userGroups: [
          group({ id: 1, name: 'Liga Santander' }),
          group({ id: 7, name: 'Los del barrio' }),
        ],
        userGroupsLoaded: true,
        changeGroup,
        leagueKind: 'matchday',
        userId: '10',
        userName: 'Carlos',
      }),
    );

    render(
      <MemoryRouter initialEntries={['/ranking?group=7&jornada=Jornada%201']}>
        <Leaderboard />
      </MemoryRouter>,
    );

    expect(changeGroup).toHaveBeenCalledWith(7);
    expect(getSelectMenu('Seleccionar jornada')).toHaveAttribute('data-value', 'Jornada 1');
  });

  it('ordena por la jornada seleccionada al pulsar su columna', () => {
    const twoParticipants = [
      ...sampleLeaderboard,
      {
        id: 2,
        userId: 20,
        name: 'Laura',
        predictionName: 'Porra 2',
        total: 10,
        matchPoints: 10,
        r1: 0,
        r32: 0,
        r16: 0,
        qf: 0,
        sf: 0,
        finals: 0,
        scorer: 0,
        pending: false,
      },
    ];

    appState.mockReturnValue(
      appStateWith({
        leaderboardData: twoParticipants.map(participantScore),
        leaderboardMatchdays: [
          {
            date: null,
            label: 'Jornada 1',
            current: false,
            finished: true,
            matchCount: 2,
            pointsByPrediction: { 1: 3, 2: 1 },
          },
          {
            date: null,
            label: 'Jornada 2',
            current: true,
            finished: false,
            matchCount: 2,
            pointsByPrediction: { 1: 4, 2: 8 },
          },
        ],
        loading: false,
        activeGroupName: 'Liga Santander',
        activeGroupId: '1',
        activeGroupPichichi: false,
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        activeGroupAdminId: 1,
        userId: '10',
        userName: 'Carlos',
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTitle('Ordenar por Jornada 2'));

    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Laura');
    expect(rows[1]).toHaveTextContent('Carlos');
  });

  it('muestra "Sin pagar" en participantes con el pago pendiente', () => {
    appState.mockReturnValue(
      appStateWith({
        leaderboardData: [participantScore({ ...sampleLeaderboard[0], pending: true })],
        leaderboardMatchdays: [],
        loading: false,
        activeGroupName: 'Liga Santander',
        activeGroupId: '1',
        activeGroupPichichi: false,
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        activeGroupAdminId: 1,
        userId: '20',
        userName: 'Otro',
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    expect(screen.getByText('Sin pagar')).toBeInTheDocument();
    expect(screen.queryByText(/Pendiente/)).not.toBeInTheDocument();
  });

  it('en la Fórmula 1 no ofrece abrir a cada participante ni las jornadas', () => {
    appState.mockReturnValue(
      appStateWith({
        leaderboardData: [participantScore(sampleLeaderboard[0])],
        leaderboardMatchdays: [],
        loading: false,
        activeGroupName: 'Paddock',
        activeGroupId: '1',
        activeGroupPichichi: false,
        activeGroupPoolFormat: 'GRAND_PRIX',
        leagueKind: 'grandPrix',
        activeGroupAdminId: 1,
        userId: '20',
        userName: 'Otro',
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    expect(screen.getAllByText('Carlos').length).toBeGreaterThan(0);
    expect(
      screen.queryByRole('button', { name: /Ver jornadas|Ver porra/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Puntos de jornada/)).not.toBeInTheDocument();
  });

  it('muestra las columnas del cuadro eliminatorio en modalidad FULL_BRACKET', () => {
    appState.mockReturnValue(
      appStateWith({
        leaderboardData: sampleLeaderboard.map(participantScore),
        loading: false,
        activeGroupName: 'Mundial 2026',
        activeGroupId: '2',
        activeGroupPichichi: true,
        activeGroupPoolFormat: 'FULL_BRACKET',
        activeGroupAdminId: 1,
        userId: '10',
        userName: 'Carlos',
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent?.replace(/[▼▲\s]/g, ''))).toContain('Dieciseisavos');
    expect(headers.map((h) => h.textContent?.replace(/[▼▲\s]/g, ''))).toContain('Octavos');
    expect(headers.map((h) => h.textContent?.replace(/[▼▲\s]/g, ''))).toContain('Pichichi');

    const row = screen.getByRole('row', { name: /Carlos/ });
    const cells = row.querySelectorAll('td');
    expect(cells.length).toBe(headers.length);
  });

  it('de un torneo que empieza en octavos no enseña la columna de dieciseisavos', () => {
    appState.mockReturnValue(
      appStateWith({
        leaderboardData: sampleLeaderboard.map(participantScore),
        loading: false,
        activeGroupName: 'Eurocopa 2024',
        activeGroupId: '2',
        activeGroupPoolFormat: 'FULL_BRACKET',
        activeTournamentRounds: { firstRound: 'r16', thirdPlaceMatch: false },
        leagueKind: 'groupStage',
        userId: '10',
        userName: 'Carlos',
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    const headers = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent?.replace(/[▼▲\s]/g, ''));
    expect(headers).not.toContain('Dieciseisavos');
    expect(headers).toEqual(expect.arrayContaining(['F.Grupos', 'Octavos', 'Cuartos', 'Semis']));
    const row = screen.getByRole('row', { name: /Carlos/ });
    expect(row.querySelectorAll('td').length).toBe(headers.length);
  });

  it('sin liga ni sesión invita a iniciar sesión en vez de mostrar una tabla vacía', () => {
    appState.mockReturnValue(
      appStateWith({ activeGroupId: undefined, userName: undefined, loading: false }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('muestra la carga mientras el ranking no ha llegado, sin podio a cero', () => {
    appState.mockReturnValue(
      appStateWith({ activeGroupId: '1', loadingLeaderboard: true, loading: false }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/0 pts/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('si la clasificación no se puede pedir, lo dice y deja reintentar en vez de decir que no hay nadie', () => {
    const retryLeaderboard = vi.fn();
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '1',
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        leaderboardError: true,
        retryLeaderboard,
      }),
    );

    render(
      <MemoryRouter>
        <Leaderboard />
      </MemoryRouter>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar la clasificación.');
    expect(screen.queryByText(/Todavía no hay participantes/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(retryLeaderboard).toHaveBeenCalledTimes(1);
  });

  it('si ha fallado la liga entera tampoco dice que no hay participantes', () => {
    appState.mockReturnValue(
      appStateWith({ activeGroupId: '1', leagueKind: 'error', groupError: new Error('caído') }),
    );

    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <Leaderboard />
        </QueryClientProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/Todavía no hay participantes/)).not.toBeInTheDocument();
  });
});
