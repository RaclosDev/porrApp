import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import GroupsView from '../../components/prediction/GroupsView';

it('los grupos salen de la A a la L aunque se guardaran en otro orden', () => {
  const groups = Object.fromEntries(
    ['E', 'I', 'F', 'C', 'A', 'L', 'B'].map((g) => [g, [`${g}1`, `${g}2`]]),
  );
  render(
    <GroupsView part={{ groups } as never} points={null as never} renderGroupTeam={() => null} />,
  );
  expect(screen.getAllByText(/^Grupo /).map((title) => title.textContent)).toEqual(
    ['A', 'B', 'C', 'E', 'F', 'I', 'L'].map((g) => `Grupo ${g}`),
  );
});
