import { appState, type AppState } from '../context/leagueDataMock';
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PredictionViewer from '../../components/PredictionViewer';
import { useMyLeaguePrediction } from '../../hooks/useLeaguePredictions';
import { usePredictionViewerData } from '../../hooks/usePredictionViewerData';
import type { PredictionSummary } from '../../types/api';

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
