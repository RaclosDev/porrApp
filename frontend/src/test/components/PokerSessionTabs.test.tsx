import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import PokerSessionTabs from '../../components/poker/PokerSessionTabs';
import type { PokerSession } from '../../services/endpoints/poker';

const year = new Date().getFullYear();
let ids = 0;
const on = (day: number, time?: string, place?: string) =>
  ({
    id: ++ids,
    date: `${year}-12-${day}`,
    time,
    place: place ? { name: place } : null,
    startedAt: 1,
    entries: [],
  }) as unknown as PokerSession;

function labels(...sessions: PokerSession[]) {
  const { unmount } = render(
    <MemoryRouter>
      <PokerSessionTabs sessions={sessions} selectedId={sessions[0].id} myPlayerId={null} />
    </MemoryRouter>,
  );
  const names = screen
    .getAllByRole('tab')
    .map((tab) => tab.querySelector('.tabs-label')?.textContent);
  unmount();
  return names;
}

it('distingue los torneos del mismo día por la hora, el lugar o su número', () => {
  expect(labels(on(24, '18:00'), on(25, '18:00'))).toEqual(['24 dic', '25 dic']);
  expect(labels(on(24, '18:00', 'Bar'), on(24, '21:00', 'Bar'), on(26, '21:00'))).toEqual([
    '24 dic · 18:00',
    '24 dic · 21:00',
    '26 dic',
  ]);
  expect(labels(on(24, '18:00', 'Bar'), on(24, '18:00', 'Casa'))).toEqual([
    '24 dic · Bar',
    '24 dic · Casa',
  ]);
  const [first, second] = [on(24), on(24)];
  expect(labels(first, second)).toEqual(['24 dic · 1', '24 dic · 2']);
  // El número es el orden en que se crearon, aunque la mesa los enseñe en otro.
  expect(labels(second, first)).toEqual(['24 dic · 2', '24 dic · 1']);
  // Si solo uno dice la hora no hacen falta números.
  expect(labels(on(24), on(24, '21:00'))).toEqual(['24 dic', '24 dic · 21:00']);
});
