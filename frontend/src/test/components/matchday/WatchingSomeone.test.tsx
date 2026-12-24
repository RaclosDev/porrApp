import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FixtureCard from '../../../components/matchday/FixtureCard';
import FightCard from '../../../components/matchday/FightCard';
import { matchdayFixture } from '../../context/fixtures';
import SurvivorStatusBar from '../../../components/matchday/SurvivorStatusBar';
import StatusFilterTabs from '../../../components/matchday/StatusFilterTabs';
import ScorerPickCard from '../../../components/matchday/ScorerPickCard';
import { useScorerPick } from '../../../hooks/useScorerPick';
import type { DraftPrediction } from '../../../utils/matchday';
import type { MatchdayFixture, MatchVoter } from '../../../types/api';

vi.mock('../../../hooks/useScorerPick', () => ({
  useScorerPick: vi.fn(),
  useCompetitionPlayers: () => ({ players: [] }),
}));

const focus = { userId: 7, name: 'Dani' };
const dani = (pick: Partial<MatchVoter> = {}): MatchVoter => ({
  userId: 7,
  name: 'Dani',
  avatarUrl: null,
  ...pick,
});
const away = (pick?: Partial<MatchVoter>) => ({
  matchId: 9,
  home: [],
  draw: [],
  away: [dani(pick)],
});
/** Lo mío: gana el local. Nunca puede salir mirando a Dani. */
const mine: DraftPrediction = { homeScore: '2', awayScore: '0', sign: '1' };
const teams = { homeTeam: 'Alfa', awayTeam: 'Beta', homeTeamId: 1, awayTeamId: 2 };

const kinds: Record<string, Partial<MatchdayFixture>> = {
  fútbol: { scorePick: true },
  NFL: { sport: 'AMERICAN_FOOTBALL' },
  tenis: { sport: 'TENNIS', setsToWin: 2 },
  LoL: { sport: 'LEAGUE_OF_LEGENDS', setsToWin: 2, bestOf: 3 },
  superviviente: {},
};

const watch = (
  kind: string,
  fixture: Partial<MatchdayFixture>,
  props: Partial<Parameters<typeof FixtureCard>[0]> = {},
) =>
  render(
    <FixtureCard
      fixture={matchdayFixture({ matchId: 9, ...teams, ...kinds[kind], ...fixture })}
      prediction={mine}
      locked
      onQuickSign={vi.fn()}
      onTennisPick={vi.fn()}
      onScorePick={vi.fn()}
      onShowFriends={vi.fn()}
      focus={focus}
      survivor={
        kind === 'superviviente'
          ? { usedTeams: new Map(), eliminated: false, onPick: vi.fn() }
          : undefined
      }
      {...props}
    />,
  );

const pressed = () =>
  screen
    .queryAllByRole('button', { pressed: true })
    .map((button) => button.textContent)
    .join('|');

describe.each(Object.keys(kinds))('mirando a otra persona en %s', (kind) => {
  it('en un partido cerrado sale lo suyo y no lo mío', () => {
    watch(
      kind,
      {
        locked: true,
        finished: true,
        actualHomeScore: 2,
        actualAwayScore: 0,
        winnerSign: '1',
        pointsAwarded: 3,
        scoringDetails: 'Mis puntos',
      },
      { voters: away() },
    );

    expect(pressed()).toBe(kind === 'fútbol' ? '2' : 'Beta');
    expect(screen.getByTestId('focus-pick')).toHaveTextContent(/✗ Dani (predijo gana|eligió) Beta/);
    expect(screen.queryByText(/Mis puntos/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tu marcador/)).not.toBeInTheDocument();
  });

  it('en uno abierto dice que está oculta y no hay nada que pulsar', () => {
    watch(kind, { locked: false }, { locked: false, notSent: true });

    expect(screen.getByTestId('focus-pick')).toHaveTextContent('Dani: oculta hasta que empiece');
    expect(
      screen.queryAllByRole('button').map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Ver predicciones de Alfa - Beta']);
    expect(screen.queryByLabelText(/Goles de/)).not.toBeInTheDocument();
    expect(screen.queryByText('Sin enviar')).not.toBeInTheDocument();
  });

  it('sin respuesta del servidor no enseña lo mío', () => {
    watch(kind, { locked: true });

    expect(pressed()).toBe('');
    expect(screen.getByTestId('focus-pick')).toHaveTextContent('Dani sin datos');
  });
});

it('en tenis y LoL salen también los sets que predijo', () => {
  watch('LoL', { locked: true }, { voters: away({ homeScore: 1, awayScore: 2 }) });

  expect(pressed()).toBe('Beta|2-1');
});

it('en fútbol, el marcador que predijo', () => {
  watch('fútbol', { locked: true }, { voters: away({ homeScore: 1, awayScore: 2 }) });

  expect(screen.getByTestId('focus-pick')).toHaveTextContent('Dani predijo gana Beta (2) · 1-2');
});

it('superviviente: un empate que salva no se marca como fallo', () => {
  watch(
    'superviviente',
    { locked: true, finished: true, actualHomeScore: 1, actualAwayScore: 1 },
    {
      voters: away(),
      survivor: { usedTeams: new Map(), eliminated: false, drawSurvives: true, onPick: vi.fn() },
    },
  );

  expect(screen.getByTestId('focus-pick')).toHaveTextContent('✓ Dani eligió Beta');
});

it('superviviente: en los partidos que no eligió no dice nada', () => {
  watch('superviviente', { locked: true }, { voters: { ...away(), away: [] } });

  expect(screen.queryByTestId('focus-pick')).not.toBeInTheDocument();
});

describe('en una pelea de la UFC', () => {
  const fight = {
    eventId: '1',
    eventName: 'UFC',
    segment: 'MAIN' as never,
    order: 1,
    weightClass: null,
    scheduledRounds: 3,
    homeRecord: null,
    awayRecord: null,
    resultMethod: null,
    resultDetail: null,
    resultRound: null,
    resultClock: null,
    winner: null,
  };
  const show = (locked: boolean) =>
    render(
      <FightCard
        fixture={matchdayFixture({ matchId: 9, ...teams, locked, fight })}
        prediction={{ ...mine, method: 'DECISION' }}
        locked={locked}
        onPick={vi.fn()}
        focus={focus}
        voters={locked ? away({ method: 'KO_TKO', round: 2 }) : undefined}
      />,
    );

  it('cerrada, sale lo suyo', () => {
    show(true);
    expect(pressed()).toBe('Beta|KO/TKO|2');
  });

  it('abierta, está oculta y no se puede tocar', () => {
    show(false);
    expect(pressed()).toBe('');
    screen.getAllByRole('button').forEach((button) => expect(button).toBeDisabled());
    expect(screen.getByTestId('focus-pick')).toHaveTextContent('oculta hasta que empiece');
  });
});

it('el estado de superviviente habla de esa persona, y sin datos lo dice', () => {
  const status = {
    eliminated: false,
    survived: 2,
    eliminatedRound: null,
    missed: false,
    picks: [],
  };
  const { rerender } = render(<SurvivorStatusBar status={status} name="Dani" />);
  expect(screen.getByText('Sigue vivo')).toBeInTheDocument();

  rerender(<SurvivorStatusBar status={null} name="Dani" />);
  expect(screen.getByText('Dani: sin datos')).toBeInTheDocument();
});

it('no sale la pestaña con lo que me falta a mí', () => {
  const counts = { upcoming: 3, pending: 2, finished: 0 };
  render(<StatusFilterTabs value="UPCOMING" onChange={vi.fn()} watching counts={counts} />);
  expect(screen.queryByText('Por completar')).not.toBeInTheDocument();
});

describe('pichichi', () => {
  const pick = (userId: number, writtenName: string) => ({ userId, writtenName, status: 'NONE' });
  const show = (locked: boolean) => {
    vi.mocked(useScorerPick).mockReturnValue({
      state: { enabled: true, inBracket: false, locked, mine: pick(1, 'El mío') },
      picks: locked ? [pick(1, 'El mío'), pick(7, 'El suyo')] : [],
      save: {},
    } as never);
    render(<ScorerPickCard groupId={1} competitionId={2} canEdit focus={focus} />);
  };

  it('cerrado, sale el suyo', () => {
    show(true);
    expect(screen.getByRole('status')).toHaveTextContent('Dani: El suyo');
    expect(screen.queryByText(/Tu pichichi/)).not.toBeInTheDocument();
  });

  it('abierto, está oculto y no se puede cambiar el mío', () => {
    show(false);
    expect(screen.getByRole('status')).toHaveTextContent('Dani: oculto hasta que se cierre');
    expect(screen.queryByText(/El mío/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
