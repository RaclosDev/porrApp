import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import OfficialGroupsView from '../../components/Home/OfficialGroupsView';
import { WORLD_CUP_2026_FORMAT } from '../../utils/firstKnockoutRound';
import { appState, useTournamentData, type AppState } from '../context/leagueDataMock';
import { game, standing } from '../fixtures';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../components/Home/BestThirdsPanel', () => ({ default: () => null }));
vi.mock('../../components/Home/LiveMatchesPanel', () => ({ default: () => null }));

const show = (allGames: ReturnType<typeof game>[]) => {
  appState.mockImplementation(() => ({ allGames, loading: false }) as unknown as AppState);
  render(<OfficialGroupsView />);
};

beforeEach(() => {
  useTournamentData.mockReturnValue({
    format: WORLD_CUP_2026_FORMAT,
    groupOdds: { E: [{ name: 'Alemania' }], D: [{ name: 'EEUU' }, { name: 'Paraguay' }] },
    groupStandings: {
      E: { Alemania: standing({ mp: 3, pos: 1, status: 3 }) },
      D: {
        EEUU: standing({ mp: 3, pos: 1, status: 3 }),
        Paraguay: standing({ mp: 3, pos: 3, status: 3 }),
      },
    },
  } as never);
});

it('un tercero lleva «Clas.» en cuanto se sabe su cruce', () => {
  show([game({ round: 'r32', home: 'Alemania', away: 'Paraguay' })]);
  expect(screen.getAllByText('Clas.')).toHaveLength(1);
});

it('sin cruce conocido, el tercero no lleva nada', () => {
  show([]);
  expect(screen.queryByText('Clas.')).not.toBeInTheDocument();
});
