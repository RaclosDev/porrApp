import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import NewMatch from '../../components/board/NewMatch';
import { createMatch } from '../../services/endpoints/board';
import { league } from '../boardFixtures';

vi.mock(import('../../services/endpoints/board'), async (original) => ({
  ...(await original()),
  createMatch: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(createMatch).mockReset().mockRejectedValue(new Error('sin respuesta'));
});

it('repetir «empezar» tras perder la respuesta lleva la misma clave; otra partida, otra', async () => {
  const board = {
    busy: false,
    changeMatch: (action: () => Promise<unknown>) => action().catch(() => undefined),
  };
  render(
    <MemoryRouter>
      <NewMatch board={board as never} league={league()} />
    </MemoryRouter>,
  );
  const players = league().players;
  const pick = async (name: string) =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name: new RegExp(name) })));
  const start = async () =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name: /Empezar/ })));
  const keys = () => vi.mocked(createMatch).mock.calls.map(([, draft]) => draft.clientRequestId);

  await start();
  await start();
  expect(keys()).toHaveLength(2);
  expect(keys()[0]).toBeTruthy();
  expect(keys()[1]).toBe(keys()[0]);

  await pick(players[players.length - 1].name);
  await start();
  expect(keys()).toHaveLength(3);
  expect(keys()[2]).not.toBe(keys()[0]);
});
