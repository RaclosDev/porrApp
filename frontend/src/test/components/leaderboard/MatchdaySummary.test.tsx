import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MatchdaySummary from '../../../components/leaderboard/MatchdaySummary';
import type { MatchdayPoints } from '../../../types/api';
import { getSelectMenu } from '../../selectMenu';

const matchday = {
  label: 'Jornada 12',
  current: true,
  finished: false,
  matchCount: 10,
  pointsByPrediction: {},
} as unknown as MatchdayPoints;

function renderSummary(fightCard = false, onStep = vi.fn()) {
  render(
    <MatchdaySummary
      matchday={matchday}
      matchdays={[matchday]}
      selectedLabel="Jornada 12"
      canGoPrev={false}
      canGoNext
      onSelect={vi.fn()}
      onStep={onStep}
      fightCard={fightCard}
    />,
  );
  return onStep;
}

describe('MatchdaySummary', () => {
  it('es solo el selector de jornada, sin título, estado ni enlaces', () => {
    renderSummary();

    expect(getSelectMenu('Seleccionar jornada')).toHaveTextContent('Jornada 12 · actual');
    expect(screen.queryByText('Jornada actual')).toBeNull();
    expect(screen.queryByText('10 partidos')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('las flechas cambian de jornada y se desactivan en los extremos', () => {
    const onStep = renderSummary();

    expect(screen.getByRole('button', { name: 'Jornada anterior' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Jornada siguiente' }));
    expect(onStep).toHaveBeenCalledWith(1);
  });

  it('en la UFC habla de veladas', () => {
    renderSummary(true);

    expect(getSelectMenu('Seleccionar velada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Velada anterior' })).toBeInTheDocument();
  });

  it('con la competición terminada la última ya no es la actual', () => {
    const last = { ...matchday, finished: true };
    render(
      <MatchdaySummary
        matchday={last}
        matchdays={[last]}
        selectedLabel="Jornada 12"
        canGoPrev={false}
        canGoNext={false}
        onSelect={vi.fn()}
        onStep={vi.fn()}
      />,
    );
    expect(getSelectMenu('Seleccionar jornada')).not.toHaveTextContent('actual');
  });
});
