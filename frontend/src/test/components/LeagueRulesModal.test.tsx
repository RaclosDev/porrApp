import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LeagueRulesModal from '../../components/LeagueRulesModal';
import { DEFAULT_SCORING, leagueScoring } from '../fixtures';

const api = vi.hoisted(() => ({ fetchLeagueScoring: vi.fn(), fetchGroup: vi.fn() }));
vi.mock('../../services/api', () => api);

describe('LeagueRulesModal', () => {
  beforeEach(() => {
    api.fetchLeagueScoring.mockReset().mockResolvedValue(leagueScoring());
    api.fetchGroup.mockReset().mockResolvedValue({ lockMode: null });
  });

  const setup = (group: Parameters<typeof LeagueRulesModal>[0]['group']) =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <LeagueRulesModal group={group} onClose={vi.fn()} />
      </QueryClientProvider>,
    );

  const pointsOf = (label: string) =>
    within(screen.getByText(label).closest('.scoring-row') as HTMLElement).getByText(/\d+/)
      .textContent;

  it('abre en Puntuación con la tabla del cuadro completo, sin campos editables', async () => {
    setup({ id: 7, name: 'Los del barrio', rules: 'Cuota de 10 €' });

    expect(await screen.findByText('Fase de grupos')).toBeInTheDocument();
    expect(api.fetchLeagueScoring).toHaveBeenCalledWith(7);
    expect(screen.getByRole('tab', { name: 'Puntuación' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(pointsOf('Dieciseisavos')).toContain('10');
    expect(pointsOf('Campeón')).toContain('50');
    expect(screen.getByText('Pichichi')).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.queryByText('Cuota de 10 €')).not.toBeInTheDocument();
  });

  it('de un torneo que empieza en octavos no enseña dieciseisavos ni tercer puesto', async () => {
    api.fetchLeagueScoring.mockResolvedValue(
      leagueScoring({ tournamentRounds: { firstRound: 'r16', thirdPlaceMatch: false } }),
    );
    setup({ id: 7, name: 'Eurocopa' });

    expect(await screen.findByText('Octavos')).toBeInTheDocument();
    expect(pointsOf('Octavos')).toContain('15');
    expect(screen.queryByText('Dieciseisavos')).not.toBeInTheDocument();
    expect(screen.queryByText('Tercer puesto')).not.toBeInTheDocument();
    expect(screen.getByText('Campeón')).toBeInTheDocument();
  });

  it('un cuadro propio de una sola final enseña solo campeón y subcampeón, y los Worlds no enseñan grupos', async () => {
    api.fetchLeagueScoring.mockResolvedValue(
      leagueScoring({
        poolFormat: 'FULL_BRACKET',
        sport: 'LEAGUE_OF_LEGENDS',
        tournamentRounds: { firstRound: 'final', thirdPlaceMatch: false },
      }),
    );
    setup({ id: 7, name: 'Worlds' });

    expect(await screen.findByText('Campeón')).toBeInTheDocument();
    expect(screen.getByText('Subcampeón')).toBeInTheDocument();
    for (const text of ['Pasa de grupo', 'Semifinales', 'Tercer puesto']) {
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    }
  });

  it('enseña solo las reglas de cada formato', async () => {
    api.fetchLeagueScoring.mockResolvedValue(
      leagueScoring({
        poolFormat: 'MATCH_DAY',
        pichichi: false,
        rules: { ...DEFAULT_SCORING, exactScorePoints: 8 },
      }),
    );
    setup({ id: 7, name: 'Jornadas' });

    expect(await screen.findByText('Signo 1X2')).toBeInTheDocument();
    const points = (label: string) =>
      screen.getByText(label).closest('.scoring-row')?.querySelector('.scoring-points');
    expect(points('Resultado exacto')).toHaveTextContent('8 pts');
    expect(points('Bonus por diferencia de goles')).toHaveTextContent('1 pt');
    expect(
      screen.getByText('Signo 1X2').closest('.scoring-row')?.querySelector('.scoring-points'),
    ).toHaveTextContent('3 pts');
    expect(screen.queryByText('Campeón')).not.toBeInTheDocument();
    expect(screen.queryByText('Pichichi')).not.toBeInTheDocument();
  });

  it('en una liga a 1X2 no enseña el resultado exacto ni la diferencia de goles', async () => {
    api.fetchLeagueScoring.mockResolvedValue(
      leagueScoring({
        poolFormat: 'MATCH_DAY',
        pichichi: false,
        rules: { ...DEFAULT_SCORING, scorePrediction: 0 },
      }),
    );
    setup({ id: 7, name: 'Jornadas' });

    const row = (await screen.findByText('Predecir el marcador')).closest('.scoring-row');
    expect(row?.querySelector('.scoring-points')).toHaveTextContent('No');
    expect(screen.getByText('Signo 1X2')).toBeInTheDocument();
    expect(screen.queryByText('Resultado exacto')).not.toBeInTheDocument();
    expect(screen.queryByText('Bonus por diferencia de goles')).not.toBeInTheDocument();
  });

  it('en el LoL por jornadas puntúan el ganador y el resultado de la serie', async () => {
    api.fetchLeagueScoring.mockResolvedValue(
      leagueScoring({ poolFormat: 'MATCH_DAY', pichichi: false, sport: 'LEAGUE_OF_LEGENDS' }),
    );
    setup({ id: 7, name: 'Worlds' });

    expect(await screen.findByText('Resultado de la serie')).toBeInTheDocument();
    expect(pointsOf('Ganador acertado')).toContain('3');
    expect(screen.queryByText('Predecir el marcador')).not.toBeInTheDocument();
  });

  it('las porras de solo eliminatorias no muestran la fase de grupos', async () => {
    api.fetchLeagueScoring.mockResolvedValue(leagueScoring({ poolFormat: 'KNOCKOUTS_ONLY' }));
    setup({ id: 7, name: 'Cruces' });

    expect(await screen.findByText('Dieciseisavos')).toBeInTheDocument();
    expect(screen.queryByText('Fase de grupos')).not.toBeInTheDocument();
  });

  it('muestra las normas en su pestaña', async () => {
    setup({ id: 7, name: 'Los del barrio', rules: 'Cuota de 10 € por Bizum' });

    fireEvent.click(screen.getByRole('tab', { name: 'Normas' }));

    expect(screen.getByText('Cuota de 10 € por Bizum')).toBeInTheDocument();
    expect(screen.queryByText('Fase de grupos')).not.toBeInTheDocument();
  });

  it('sin liga activa no pide la puntuación', () => {
    setup({ id: '', name: 'Ninguna' });

    expect(screen.getByText('Elige una liga para ver su puntuación.')).toBeInTheDocument();
    expect(api.fetchLeagueScoring).not.toHaveBeenCalled();
  });

  it('cuenta cuándo se cierra cada partido y la cuota con cómo pagarla', async () => {
    setup({
      id: 7,
      name: 'Oficina',
      lockMode: 'PER_MATCH',
      lockOffsetMinutes: 60,
      entryFee: true,
      entryFeeNote: '10 € por Bizum',
    });

    expect(
      await screen.findByText('Cada partido se cierra 1 hora antes de empezar.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/10 € por Bizum\. Sin pagar no tienes puesto/)).toBeInTheDocument();
    expect(api.fetchGroup).not.toHaveBeenCalled();
  });

  it('si la lista de ligas no trae el cierre, lo saca de la ficha de la liga', async () => {
    api.fetchGroup.mockResolvedValue({ lockMode: 'PER_ROUND', lockOffsetMinutes: 0 });
    setup({ id: 7, name: 'Oficina' });

    expect(
      await screen.findByText('Toda la jornada se cierra con su primer partido.'),
    ).toBeInTheDocument();
  });
});
