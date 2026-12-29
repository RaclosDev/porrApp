import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import ThirdsView from '../../components/prediction/ThirdsView';

it('un tercero elegido que no pasó no lleva el recuadro verde de acierto', () => {
  const colors: Record<string, string> = {
    Corea: 'var(--miss)',
    Bosnia: 'var(--hit)',
    Irán: 'inherit',
  };
  render(
    <ThirdsView
      advancingThirds={['Corea', 'Bosnia', 'Irán']}
      allThirdTeams={['Corea', 'Bosnia', 'Irán'].map((team, i) => ({ group: 'ABG'[i], team }))}
      getGroupTeamData={(_group, team) => ({ color: colors[team], mp: 3, status: 0 })}
    />,
  );
  const box = (team: string) => screen.getByText(team).closest('.viewer-group');

  expect(box('Corea')).not.toHaveClass('border-[var(--hit)]');
  expect(box('Corea')).toHaveTextContent('Pasa');
  expect(box('Bosnia')).toHaveClass('border-[var(--hit)]');
  expect(box('Irán')).toHaveClass('border-[var(--hit)]');
});
