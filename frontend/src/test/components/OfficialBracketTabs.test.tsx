import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import OfficialBracketTabs from '../../components/official/OfficialBracketTabs';

it('con una sola pestaña no hay barra; con dos, sí', () => {
  const tabs = (showMatches: boolean) => (
    <OfficialBracketTabs
      activeTab="cuadro"
      setActiveTab={vi.fn()}
      activePanel={null}
      setActivePanel={vi.fn()}
      activeGroupPichichi={false}
      showGroups={false}
      showMatches={showMatches}
    />
  );
  const { container, rerender } = render(tabs(false));
  expect(container).toBeEmptyDOMElement();
  rerender(tabs(true));
  expect(screen.getAllByRole('tab')).toHaveLength(2);
});
