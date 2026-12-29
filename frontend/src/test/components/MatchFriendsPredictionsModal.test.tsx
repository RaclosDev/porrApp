import { matchdayFixture, friendPrediction } from '../context/fixtures';
import type { MatchdayFixture } from '../../types/api';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MatchFriendsPredictionsModal from '../../components/MatchFriendsPredictionsModal';
import { fetchMatchdayFriendPredictions } from '../../services/api';

vi.mock('../../services/api', () => ({
  fetchMatchdayFriendPredictions: vi.fn(),
}));

const match = matchdayFixture({
  matchId: 99,
  homeTeam: 'Athletic Club',
  awayTeam: 'Real Sociedad',
  homeTeamLogo: '/logos/athletic.png',
  awayTeamLogo: '/logos/sociedad.png',
  matchDate: '2026-10-28T09:16:00',
  round: 'Jornada 12',
  finished: false,
  locked: false,
});

function renderModal(overrides: Partial<MatchdayFixture> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MatchFriendsPredictionsModal
        groupId="1"
        match={{ ...match, ...overrides }}
        onClose={() => {}}
      />
    </QueryClientProvider>,
  );
}

describe('MatchFriendsPredictionsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('dice el día de una jornada sin número, no su nombre interno', async () => {
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValue([]);
    renderModal({ round: 'Fecha 2026-12-29' });
    expect(await screen.findByText('Martes 29 dic')).toBeInTheDocument();
    expect(screen.queryByText(/2026-12-29/)).toBeNull();
  });

  it('muestra los avatares y diferencia pronósticos ocultos de pendientes', async () => {
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValue(
      [
        {
          userId: 1,
          participantName: 'Toto',
          avatarUrl: '/api/users/1/avatar?v=10',
          hasPredicted: true,
          scoringDetails: '🔒 Pronóstico oculto hasta el pitido inicial',
          isCaller: false,
          updatedAt: '2026-10-28T13:59:00',
        },
        {
          userId: 2,
          participantName: 'Raclos',
          avatarUrl: null,
          hasPredicted: false,
          scoringDetails: '⏳ Pendiente de pronosticar',
          isCaller: true,
          updatedAt: null,
        },
        {
          userId: 3,
          participantName: 'Giorgi - Winamax',
          avatarUrl: null,
          hasPredicted: true,
          homeScore: 2,
          awayScore: 1,
          sign: '1',
          isCaller: false,
          updatedAt: '2026-10-28T09:16:00',
        },
      ].map(friendPrediction),
    );

    renderModal();

    expect(await screen.findByText('Toto')).toBeInTheDocument();
    expect(screen.getByText('Jornada 12')).toBeInTheDocument();
    expect(screen.getByText('2/3 con predicción')).toBeInTheDocument();

    const avatarSources = screen
      .getAllByTestId('avatar-image')
      .map((avatar) => avatar.querySelector('img')?.getAttribute('src'));
    // Sin foto no se pide /avatar (daría 404): se genera el avatar en el cliente.
    expect(avatarSources).toEqual(['/api/users/1/avatar?v=10']);
    // Cuando la foto llega, sus iniciales se quitan y solo quedan las de quien no tiene.
    fireEvent.load(screen.getByTestId('avatar-image').querySelector('img')!);
    expect(screen.getAllByTestId('avatar-generated')).toHaveLength(2);

    expect(screen.getByText('Oculto')).toBeInTheDocument();
    expect(screen.getByText('Pendiente')).toBeInTheDocument();
    // Liga 1X2: se ve el signo, no el marcador guardado.
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.queryByText('2 - 1')).not.toBeInTheDocument();
    expect(screen.getByText('Tú')).toBeInTheDocument();
  });

  it('marca como sin pronóstico los partidos ya bloqueados', async () => {
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValue(
      [
        {
          userId: 2,
          participantName: 'Raclos',
          avatarUrl: null,
          hasPredicted: false,
          scoringDetails: '❌ Sin pronóstico (0 pts)',
          isCaller: true,
          updatedAt: null,
        },
      ].map(friendPrediction),
    );

    renderModal({ locked: true });

    expect(await screen.findByText('Sin predicción')).toBeInTheDocument();
    expect(screen.queryByText('Pendiente')).not.toBeInTheDocument();
  });

  it('agrupa por signo un partido finalizado y muestra las predicciones sin marcador', async () => {
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValue(
      [
        { userId: 1, participantName: 'Toto', hasPredicted: true, sign: '1', pointsAwarded: 0 },
        { userId: 2, participantName: 'Vitty', hasPredicted: true, sign: 'X', pointsAwarded: 3 },
        {
          userId: 3,
          participantName: 'Raclos',
          hasPredicted: true,
          homeScore: 2,
          awayScore: 1,
          sign: '1',
          pointsAwarded: 0,
          isCaller: true,
          updatedAt: '2026-11-06T21:03:00',
        },
        { userId: 4, participantName: 'Saul', hasPredicted: false },
      ].map(friendPrediction),
    );

    renderModal({ finished: true, locked: true, actualHomeScore: 0, actualAwayScore: 0 });

    expect(await screen.findByRole('region', { name: '1 · Gana Athletic Club' })).toHaveTextContent(
      /Toto.*Raclos/,
    );
    expect(screen.getByRole('region', { name: 'X · Empate' })).toHaveTextContent(/Vitty.*\+3 pts/);
    expect(screen.getByRole('region', { name: '2 · Gana Real Sociedad' })).toHaveTextContent(
      'Nadie',
    );
    expect(screen.getByRole('region', { name: '– · Sin predicción' })).toHaveTextContent('Saul');
    expect(screen.queryByText('Oculto')).not.toBeInTheDocument();
    expect(screen.queryByText('2 - 1')).not.toBeInTheDocument();
    // Tras el cierre la hora cambia al puntuar: no se enseña.
    expect(screen.queryByText(/21:03/)).not.toBeInTheDocument();
    expect(screen.queryByText(/se ven al empezar/)).not.toBeInTheDocument();
  });

  it('en una pelea de la UFC terminada pinta W y L y cómo acabó, sin marcador', async () => {
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValue(
      [{ userId: 1, participantName: 'Toto', hasPredicted: true, sign: '2' }].map(friendPrediction),
    );

    renderModal({
      homeTeam: 'Keiichiro Nakamura',
      awayTeam: 'Ollie Schmid',
      finished: true,
      locked: true,
      actualHomeScore: 0,
      actualAwayScore: 1,
      fight: {
        eventId: '1',
        eventName: 'UFC Fight Night',
        segment: 'PRELIMS',
        order: 9,
        weightClass: null,
        scheduledRounds: 3,
        homeRecord: null,
        awayRecord: null,
        resultMethod: 'DECISION',
        resultDetail: 'Decision - Split',
        resultRound: 3,
        resultClock: '5:00',
        winner: '2',
      },
    });

    expect(await screen.findByRole('region', { name: '2 · Gana Ollie Schmid' })).toHaveTextContent(
      'Toto',
    );
    expect(screen.queryByText('0 - 1')).not.toBeInTheDocument();
    expect(screen.getByTitle('Derrota')).toHaveTextContent('L');
    expect(screen.getByTitle('Victoria')).toHaveTextContent('W');
    expect(screen.getByText('Decisión dividida')).toBeInTheDocument();
    expect(screen.getByText('Asalto 3')).toBeInTheDocument();
    expect(screen.getByText('5:00')).toBeInTheDocument();
  });

  it('sin empate en el deporte no hay grupo de empate, y salen los sets de cada uno', async () => {
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValue(
      [
        { userId: 1, participantName: 'Toto', hasPredicted: true, sign: '1' },
        { userId: 2, participantName: 'Vitty', hasPredicted: true, homeScore: 2, awayScore: 1 },
      ].map(friendPrediction),
    );

    renderModal({ sport: 'TENNIS', setsToWin: 2, scorePick: false, locked: true });

    expect(await screen.findByRole('region', { name: /^1 · / })).toHaveTextContent('2-1');
    expect(screen.queryByText('Empate')).not.toBeInTheDocument();
  });

  it('al cerrarse se vuelve a pedir: lo de antes no dice que alguien no predijo', async () => {
    const fran = { userId: 1, participantName: 'Fran', hasPredicted: true };
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValueOnce([friendPrediction(fran)]);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
    const show = (locked: boolean) => (
      <QueryClientProvider client={client}>
        <MatchFriendsPredictionsModal groupId="1" match={{ ...match, locked }} onClose={() => {}} />
      </QueryClientProvider>
    );
    const { rerender } = render(show(false));
    expect(await screen.findByText('Oculto')).toBeInTheDocument();

    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValueOnce([
      friendPrediction({ ...fran, sign: '1' }),
    ]);
    rerender(show(true));
    expect(screen.getByText('Cargando predicciones…')).toBeInTheDocument();
    expect(screen.queryByText('Sin predicción')).not.toBeInTheDocument();
    expect(await screen.findByRole('region', { name: /^1 · / })).toHaveTextContent('Fran');
    expect(screen.queryByText('Sin predicción')).not.toBeInTheDocument();
  });

  it.each([
    ['2026-10-28T08:16:00', /se ven al cerrarse el partido/],
    ['2026-10-28T09:16:00', /se ven al empezar el partido/],
  ])('con el cierre a las %s dice cuándo se ven', async (lockAt, text) => {
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValue([]);
    renderModal({ lockAt });
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('si falla, se puede reintentar', async () => {
    vi.mocked(fetchMatchdayFriendPredictions).mockRejectedValueOnce(new Error('500'));
    vi.mocked(fetchMatchdayFriendPredictions).mockResolvedValue([
      friendPrediction({ userId: 1, participantName: 'Toto', hasPredicted: true }),
    ]);
    renderModal();

    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Toto')).toBeInTheDocument();
  });
});
