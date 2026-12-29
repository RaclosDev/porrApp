import { appState } from '../context/leagueDataMock';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerAvatar, PlayerCards, PlayerName } from '../../components/PlayerCard';

const score = (id: number, userId: number, name: string, total: number, pending = false) => ({
  id,
  userId,
  name,
  predictionName: null,
  avatarUrl: userId === 1 ? '/api/users/1/avatar/a' : null,
  total,
  pending,
});

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(
  () =>
    ({
      leaderboardData: [
        score(10, 1, 'Ana', 30),
        score(11, 2, 'Luis', 30),
        score(12, 3, 'Paz', 12),
        score(13, 4, 'Sin', 50, true),
      ],
      leaderboardMatchdays: [
        {
          label: 'Jornada 1',
          date: null,
          finished: true,
          current: false,
          matchCount: 10,
          pointsByPrediction: { '10': 18, '11': 10, '12': 4, '13': 40 },
        },
        {
          label: 'Jornada 2',
          date: null,
          finished: true,
          current: false,
          matchCount: 10,
          pointsByPrediction: { '10': 12, '11': 20, '12': 8 },
        },
        {
          label: 'Jornada 3',
          date: null,
          finished: false,
          current: true,
          matchCount: 10,
          pointsByPrediction: { '10': 99 },
        },
      ],
    }) as never,
);

describe('Cromo de jugador: jornadas a cero y duelo', () => {
  // El servidor solo manda los puntos positivos: quien no sale en una jornada hizo 0.
  const round = (label: string, pointsByPrediction: Record<string, number>, finished = true) => ({
    label,
    date: null,
    finished,
    current: !finished,
    matchCount: 10,
    pointsByPrediction,
  });
  const league = (extra: object = {}) =>
    ({
      userId: '1',
      leaderboardData: [score(10, 1, 'Ana', 30), score(11, 2, 'Luis', 30), score(12, 3, 'Paz', 0)],
      leaderboardMatchdays: [
        round('Jornada 1', { '10': 9 }),
        round('Jornada 2', { '10': 6, '11': 8 }),
        round('Jornada 3', { '11': 4 }),
        round('Jornada 4', { '10': 9 }),
        round('Jornada 5', { '10': 5, '11': 5 }),
        round('Jornada 6', { '10': 50 }, false),
      ],
      ...extra,
    }) as never;
  const openCard = (name: string, userId: number, extra?: object) => {
    appState.mockReturnValue(league(extra));
    render(
      <PlayerCards>
        <PlayerAvatar url={null} name={name} userId={userId} alone />
      </PlayerCards>,
    );
    fireEvent.click(screen.getByRole('button', { name: `Ver el cromo de ${name}` }));
    return within(screen.getByRole('dialog', { name: `Cromo de ${name}` }));
  };
  const original = appState.getMockImplementation();
  afterEach(() => {
    appState.mockReset();
    appState.mockImplementation(original!);
  });

  it('una jornada a cero cuenta en la media y en las últimas', () => {
    const card = openCard('Ana', 1);
    // 9 + 6 + 0 + 9 + 5 en cinco jornadas.
    expect(card.getByText('Media por jornada').nextElementSibling).toHaveTextContent('5,8 pts');
    expect(card.getByRole('list', { name: /últimas jornadas/ })).toHaveTextContent('0 pts');
  });

  it('si nadie ha puntuado, ni en la jornada ni en la liga, no hay primer puesto', () => {
    const card = openCard('Ana', 1, {
      leaderboardData: [score(10, 1, 'Ana', 0), score(11, 2, 'Luis', 0)],
      leaderboardMatchdays: [round('Jornada 1', {})],
    });
    expect(card.getByText('Puesto').nextElementSibling).toHaveTextContent('—');
    expect(card.queryByText('1.º')).not.toBeInTheDocument();
  });

  it('a otra persona le enseña el duelo desde que puntuaron los dos, sin contar empates', () => {
    expect(
      openCard('Luis', 2).getByText('Jornadas ganadas entre los dos: tú 1, Luis 2'),
    ).toBeInTheDocument();
  });

  it.each([
    ['en mi propio cromo', 'Ana', 1, {}],
    ['con quien aún no ha puntuado', 'Paz', 3, {}],
    ['sin saber quién soy', 'Luis', 2, { userId: null }],
    [
      'con quien no ha pagado',
      'Luis',
      2,
      { leaderboardData: [score(10, 1, 'Ana', 30), score(11, 2, 'Luis', 30, true)] },
    ],
  ])('no hay duelo %s', (_when, name, userId, extra) => {
    expect(openCard(name, userId, extra).queryByText(/entre los dos/)).toBeNull();
  });
});

describe('Cromo de jugador', () => {
  it('la foto abre el cromo con sus números y, dentro, la foto se amplía', () => {
    render(
      <PlayerCards>
        <PlayerAvatar url="/api/users/1/avatar/a" name="Ana" userId={1} alone />
      </PlayerCards>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ver el cromo de Ana' }));
    const card = screen.getByRole('dialog', { name: 'Cromo de Ana' });
    // Empata a puntos con Luis: comparten el primer puesto; quien no ha pagado no cuenta.
    expect(within(card).getByText('Puesto').nextElementSibling).toHaveTextContent('1.º');
    expect(within(card).getByText('Puntos').nextElementSibling).toHaveTextContent('30 pts');
    expect(within(card).getByText('Jornadas ganadas').nextElementSibling).toHaveTextContent('1');
    expect(within(card).getByText('Media por jornada').nextElementSibling).toHaveTextContent(
      '15 pts',
    );
    expect(within(card).getByText('Mejor jornada').nextElementSibling).toHaveTextContent(
      '18 pts · Jornada 1',
    );
    // De la más reciente a la más antigua: 2.ª en la jornada 2 y 1.ª en la 1 (no cuenta quien no paga).
    expect(within(card).getByRole('list', { name: /últimas jornadas/ })).toHaveTextContent(
      '2.º12 pts1.º18 pts',
    );
    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.click(within(card).getByRole('button', { name: 'Ver la foto de Ana' }));
    expect(screen.getByRole('dialog', { name: 'Foto de Ana' })).toBeTruthy();
  });

  it('junto al nombre, la foto abre el cromo pero no es otra parada de Tab', () => {
    const { container } = render(
      <PlayerCards>
        <PlayerAvatar url={null} name="Ana" userId={1} />
        <PlayerName name="Ana" userId={1} />
      </PlayerCards>,
    );
    expect(screen.getAllByRole('button', { name: 'Ver el cromo de Ana' })).toHaveLength(1);
    const photo = container.querySelector('.sheet-person-photo')!;
    expect(photo).toHaveAttribute('tabindex', '-1');
    fireEvent.click(photo);
    expect(screen.getByRole('dialog', { name: 'Cromo de Ana' })).toBeInTheDocument();
  });

  it('al cerrar el cromo la página vuelve a desplazarse', () => {
    render(
      <PlayerCards>
        <PlayerName name="Ana" userId={1} />
      </PlayerCards>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ver el cromo de Ana' }));
    expect(document.documentElement.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar cromo' }));
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.body.style.overflow).toBe('');
  });

  it('el nombre abre el cromo y su acción, aunque no tenga foto', () => {
    const run = vi.fn();
    render(
      <PlayerCards>
        <PlayerName
          name="Paz"
          userId={3}
          predictionId={12}
          action={{ label: 'Ver su predicción', run }}
        />
      </PlayerCards>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ver el cromo de Paz' }));
    const card = screen.getByRole('dialog', { name: 'Cromo de Paz' });
    expect(within(card).getByText('Puesto').nextElementSibling).toHaveTextContent('2.º');
    fireEvent.click(within(card).getByRole('button', { name: 'Ver su predicción' }));
    expect(run).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Cromo de Paz' })).toBeNull();
  });

  it('sin datos en la liga lo dice; sin proveedor la foto se amplía directamente', () => {
    const { unmount } = render(
      <PlayerCards>
        <PlayerName name="Nueva" userId={99} />
      </PlayerCards>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ver el cromo de Nueva' }));
    expect(screen.getByRole('dialog', { name: 'Cromo de Nueva' })).toHaveTextContent(
      'Aún sin predicción en esta liga.',
    );
    unmount();

    render(<PlayerAvatar url="/api/users/1/avatar/a" name="Ana" userId={1} />);
    expect(screen.getByRole('button', { name: 'Ver la foto de Ana' })).toBeTruthy();
  });
});

it('en una liga de póker no echa en falta una predicción', () => {
  const base = appState();
  appState.mockImplementation(
    () =>
      ({ ...base, leaderboardData: [], leaderboardMatchdays: [], leagueKind: 'poker' }) as never,
  );
  render(
    <PlayerCards>
      <PlayerName name="Nueva" userId={99} />
    </PlayerCards>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Ver el cromo de Nueva' }));
  expect(screen.getByRole('dialog', { name: 'Cromo de Nueva' })).not.toHaveTextContent(
    /predicción/i,
  );
  appState.mockImplementation(() => base);
});

it('en una liga por semanas habla de semanas, no de jornadas', () => {
  const state = appState();
  appState.mockReturnValueOnce({
    ...state,
    leaderboardMatchdays: state.leaderboardMatchdays.map((matchday) => ({
      ...matchday,
      label: matchday.label.replace('Jornada', 'Semana'),
    })),
  });
  render(
    <PlayerCards>
      <PlayerName name="Ana" userId={1} />
    </PlayerCards>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Ver el cromo de Ana' }));

  expect(screen.getByText('Semanas ganadas')).toBeInTheDocument();
  expect(screen.getByText('Últimas semanas')).toBeInTheDocument();
  expect(screen.queryByText(/jornada/i)).not.toBeInTheDocument();
});
