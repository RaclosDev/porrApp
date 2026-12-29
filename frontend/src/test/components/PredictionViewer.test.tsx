import { appState, type AppState } from '../context/leagueDataMock';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PredictionViewer from '../../components/PredictionViewer';
import { useMyLeaguePrediction } from '../../hooks/useLeaguePredictions';
import { usePredictionViewerData } from '../../hooks/usePredictionViewerData';
import type { PredictionSummary } from '../../types/api';
import { normalizePart } from '../../utils/predictionData';
import { buildR32FromGroups } from '../../utils/bracketDraft';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../hooks/useLeaguePredictions', () => ({ useMyLeaguePrediction: vi.fn() }));
vi.mock('../../hooks/usePredictionViewerData', () => ({ usePredictionViewerData: vi.fn() }));

const saved = (key: string, champion: string) =>
  ({ key, data: { champion } }) as unknown as PredictionSummary;

it.each([
  ['la propia, como está guardada ahora y no como estaba en la lista de la liga', '5', 'Brasil'],
  ['la de otro, de la lista de la liga', '6', 'Francia'],
])('enseña %s', (_, id, champion) => {
  vi.mocked(useMyLeaguePrediction).mockReturnValue(saved('5', 'Brasil'));
  vi.mocked(usePredictionViewerData).mockReturnValue({
    loading: true,
    points: {},
  } as unknown as ReturnType<typeof usePredictionViewerData>);
  appState.mockReturnValue({
    leagueKind: 'groupStage',
    allGames: [],
    participantsHashes: [saved('5', 'Alemania'), saved('6', 'Francia')],
  } as unknown as AppState);
  render(<PredictionViewer inline predictionId={id} />);
  expect(vi.mocked(usePredictionViewerData).mock.lastCall?.[5]).toEqual({ champion });
});

/** Porra guardada sin grupos: el visor los deduce de los dieciseisavos. */
function renderWithoutGroups(activeGroupPoolFormat: string) {
  const letters = [...'ABCDEFGHIJKL'];
  const groups = Object.fromEntries(letters.map((g) => [g, [`${g}1`, `${g}2`, `${g}3`]]));
  const odds = Object.fromEntries(
    letters.map((g) => [g, groups[g].map((name) => ({ name, win: 0, qualify: 0, outright: 0 }))]),
  );
  const thirds = letters.slice(0, 8).map((g) => `${g}3`);
  const r32 = buildR32FromGroups(groups, thirds, 2) ?? undefined;
  const part = normalizePart(
    { topologyVersion: 2, user: 'Ana', r32, groups: {}, thirds: [] },
    odds,
  );
  expect(Object.keys(part?.groups ?? {})).toHaveLength(12);

  vi.mocked(useMyLeaguePrediction).mockReturnValue(saved('5', 'Brasil'));
  vi.mocked(usePredictionViewerData).mockReturnValue({
    part,
    loading: false,
    points: { total: 0 },
    initialSection: 'groups',
    leftRounds: [],
    rightRounds: [],
    getSlotDetails: () => ({}),
    getRoundFooterTotal: () => 0,
    getCenterPointsTotal: () => 0,
    getGroupTeamData: () => ({ color: 'inherit', mp: 0, status: 0 }),
  } as unknown as ReturnType<typeof usePredictionViewerData>);
  appState.mockReturnValue({
    leagueKind: 'groupStage',
    activeGroupPoolFormat,
    groupOdds: odds,
    allGames: [],
    participantsHashes: [],
  } as unknown as AppState);
  render(<PredictionViewer inline predictionId="5" />);
}

it('en «Solo eliminatorias» enseña solo el cuadro: los grupos no los predijo nadie', () => {
  renderWithoutGroups('KNOCKOUTS_ONLY');
  expect(screen.getByRole('heading', { name: 'Porra de Ana' })).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Grupos' })).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Terceros' })).toBeNull();
  expect(screen.queryByText('Grupo A')).toBeNull();
  // El mismo visor enseña la porra de los demás.
  expect(screen.getAllByText('Puntos obtenidos')[0]).toBeInTheDocument();
  expect(screen.queryByText(/tu predicción/)).toBeNull();
});

it('una porra antigua con grupos que guardó solo los dieciseisavos sigue enseñándolos', () => {
  renderWithoutGroups('FULL_BRACKET');
  expect(screen.getByRole('tab', { name: 'Terceros' })).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Grupos' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Grupo A')).toBeVisible();
  expect(screen.getByText('A1')).toBeVisible();
});
