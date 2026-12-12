import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import RankBadge from '../../../components/leaderboard/RankBadge';

describe('RankBadge', () => {
  it('pone el podio en casillas de oro, plata y bronce solo con puntos', () => {
    const { container, rerender } = render(<RankBadge rank={1} points={30} />);
    expect(container.querySelector('.lb-rank.is-podium-1')).toHaveTextContent('1');

    rerender(<RankBadge rank={3} points={30} />);
    expect(container.querySelector('.lb-rank.is-podium-3')).toHaveTextContent('3');

    rerender(<RankBadge rank={2} points={0} />);
    expect(container.querySelector('.is-podium-2')).toBeNull();
    expect(container).toHaveTextContent('2');
  });

  it('fuera del podio, el número a secas', () => {
    const { container } = render(<RankBadge rank={9} points={4} />);
    expect(container.querySelector('.lb-rank')).toHaveTextContent('9');
    expect(container.querySelector('[class*="is-podium"]')).toBeNull();
  });
});
