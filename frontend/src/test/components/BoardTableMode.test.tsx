import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MatchSheet from '../../components/board/MatchSheet';
import type { SheetActions } from '../../components/board/sheet/sheetTypes';
import TableMode from '../../components/board/table/TableMode';
import { seating, tableTool } from '../../components/board/table/tableTools';
import type { BoardMatch, BoardRules } from '../../services/endpoints/board';
import { match, names } from '../boardFixtures';

const actions = (overrides: Partial<SheetActions> = {}): SheetActions => ({
  busy: false,
  add: vi.fn().mockResolvedValue(true),
  edit: vi.fn().mockResolvedValue(true),
  remove: vi.fn().mockResolvedValue(true),
  finish: vi.fn(),
  reopen: vi.fn(),
  rematch: vi.fn(),
  newGame: vi.fn(),
  share: vi.fn(),
  watchLink: vi.fn(),
  deleteMatch: vi.fn(),
  draftFields: vi.fn(),
  saveFields: vi.fn(),
  ...overrides,
});

/** Una partida recién empezada, con dos o tres sentados. */
function game(
  gameName: string,
  sheet: BoardMatch['sheet'],
  rules: BoardRules = {},
  seats = 2,
): BoardMatch {
  const base = match(sheet, rules, { gameName, entries: [] });
  return {
    ...base,
    sides: base.sides.slice(0, seats),
    state: {
      ...base.state,
      leaderSideIds: [],
      sides: base.state.sides.slice(0, seats).map((side) => ({
        ...side,
        total: 0,
        current: 0,
        wins: 0,
        eliminated: false,
        toTarget: rules.target ?? null,
      })),
    },
  };
}

const magic = () => game('Magic: The Gathering', 'VERSUS', { target: 2 });
const commander = () => game('Magic: Commander', 'ROUND_POINTS', { mode: 'ELIMINATION' }, 3);
const mus = () => game('Mus', 'SETS', { setPoints: 40, target: 2 });

function open(shown: BoardMatch, sheet = actions(), onClose = vi.fn()) {
  const table = (now: BoardMatch) => (
    <TableMode
      tool={tableTool(now)!}
      match={now}
      label={(side) => names.get(side.playerIds[0])!}
      actions={sheet}
      onClose={onClose}
    />
  );
  const view = render(table(shown));
  return { sheet, onClose, show: (now: BoardMatch) => view.rerender(table(now)) };
}

const tap = (name: string | RegExp, times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name }));
};
const seat = (name: string) => screen.getByRole('region', { name });
const saved = (sheet: SheetActions) => vi.mocked(sheet.add).mock.calls[0][0];

beforeEach(() => localStorage.clear());

describe('con qué se juega a pantalla completa', () => {
  it('cada juego trae su aparato', () => {
    expect(tableTool(magic())).toMatchObject({ kind: 'LIFE', start: 20, poison: true });
    expect(tableTool(commander())).toMatchObject({ start: 40, commander: true });
    expect(tableTool(game('Yu-Gi-Oh!', 'VERSUS'))).toMatchObject({ start: 8000, step: 100 });
    expect(tableTool(game('Disney Lorcana', 'VERSUS'))).toMatchObject({ start: 0, goal: 20 });
    expect(tableTool(mus())).toMatchObject({ kind: 'TALLY', stones: true, instant: 'Órdago' });
    expect(tableTool(game('Chinchón', 'ROUND_POINTS'))).toEqual({ kind: 'ROUNDS', shortcut: -10 });
  });

  it('donde no aporta nada no se ofrece', () => {
    expect(tableTool(game('Ajedrez', 'VERSUS'))).toBeNull();
    expect(tableTool(game('Virus!', 'WINNER'))).toBeNull();
    expect(tableTool(game('Pocha', 'ROUND_POINTS', { mode: 'BIDS' }))).toBeNull();
  });

  it('reparte los sitios alrededor del móvil', () => {
    expect(seating(2, true)).toEqual([[180], [0]]);
    expect(seating(5, true)).toEqual([[90, -90], [90, -90], [0]]);
    expect(seating(5, false).map((row) => row.length)).toEqual([3, 2]);
  });

  it('se abre desde el tapete', async () => {
    render(<MatchSheet match={magic()} names={names} actions={actions()} />);
    tap('Pantalla completa');
    expect(await screen.findByRole('dialog', { name: 'Magic: The Gathering' })).toBeInTheDocument();
  });
});

describe('contador de vidas', () => {
  it('en un duelo, quedarse a cero pregunta antes de apuntar la partida', async () => {
    const { sheet } = open(magic());
    tap('Bea: quitar 1', 20);
    expect(screen.getByRole('dialog', { name: 'Gana Ana' })).toBeInTheDocument();
    expect(sheet.add).not.toHaveBeenCalled();
    tap('Apuntar');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([
      { sideId: 701, won: true },
      { sideId: 702, won: false },
    ]);
  });

  it('«Seguir» no vuelve a preguntar hasta que cambie algo, y deshacer devuelve la vida', () => {
    open(magic());
    tap('Bea: quitar 1', 20);
    tap('Seguir');
    expect(screen.queryByRole('dialog', { name: 'Gana Ana' })).not.toBeInTheDocument();
    tap('Deshacer', 2);
    expect(seat('Bea')).toHaveTextContent('1');
    tap('Bea: quitar 1');
    expect(screen.getByRole('dialog', { name: 'Gana Ana' })).toBeInTheDocument();
  });

  it('lo que va en la mesa sobrevive a cerrarla', () => {
    const shown = magic();
    const first = open(shown);
    tap('Bea: quitar 1', 3);
    first.show({ ...shown, id: 777 });
    expect(seat('Bea')).toHaveTextContent('20');
    first.show(shown);
    expect(seat('Bea')).toHaveTextContent('17');
  });

  it('recién apuntada una partida, deshacer la recupera', () => {
    const shown = magic();
    const { sheet } = open({ ...shown, entries: match('VERSUS').entries });
    tap('Deshacer');
    expect(sheet.remove).toHaveBeenCalledWith(901);
  });

  it('dejar pulsado cuenta de cinco en cinco sin sumar otro al soltar', () => {
    vi.useFakeTimers();
    try {
      open(magic());
      const less = screen.getByRole('button', { name: 'Ana: quitar 1' });
      fireEvent.pointerDown(less);
      vi.advanceTimersByTime(950);
      fireEvent.pointerUp(less);
      fireEvent.click(less);
      vi.advanceTimersByTime(3000);
    } finally {
      vi.useRealTimers();
    }
    tap('Ana: sumar 1');
    expect(seat('Ana')).toHaveTextContent('11');
  });

  it('el daño de comandante baja la vida y con 21 del mismo se cae', async () => {
    const { sheet } = open(commander());
    tap('Más de Ana');
    tap('Daño del comandante de Bea: sumar 1', 20);
    tap('Listo');
    expect(seat('Ana')).toHaveTextContent('20');
    expect(screen.queryByRole('button', { name: 'Fuera' })).not.toBeInTheDocument();
    tap('Más de Ana');
    tap('Daño del comandante de Bea: sumar 1');
    tap('Listo');
    expect(screen.getByRole('dialog', { name: 'Ana: 21 de comandante' })).toBeInTheDocument();
    tap('Fuera');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([0, 1, 1]);
  });

  it('drenar quita a cada rival y suma la vida a quien drena', () => {
    open(commander());
    tap('Más de Ana');
    tap('Drenar 1');
    tap('Listo');
    expect(seat('Ana')).toHaveTextContent('42');
    expect(seat('Bea')).toHaveTextContent('39');
    expect(seat('Carlos')).toHaveTextContent('39');
  });

  it('quien gana de golpe deja a los demás empatados', async () => {
    const { sheet } = open(commander());
    tap('Opciones');
    tap(/Alguien gana ya/);
    tap('Carlos');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([0, 0, 1]);
  });
});

describe('tanteo', () => {
  it('al llegar a 40 se apunta el juego entero de una vez', async () => {
    const { sheet } = open(mus());
    tap('Bea: sumar 3');
    tap('Ana: sumar 5', 8);
    expect(screen.getByRole('dialog', { name: 'Juego para Ana' })).toBeInTheDocument();
    tap('Apuntar');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([{ points: 40 }, { points: 3 }]);
  });

  it('un órdago cierra el juego', async () => {
    const { sheet } = open(mus());
    tap('Órdago');
    tap('Bea');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([{ won: false }, { won: true }]);
  });

  it('al ping-pong hay que ganar de dos', () => {
    open(game('Ping-pong', 'SETS', { setPoints: 11, target: 3 }));
    tap('Bea: sumar 1', 10);
    tap('Ana: sumar 1', 11);
    expect(screen.queryByRole('dialog', { name: /Juego para/ })).not.toBeInTheDocument();
    tap('Ana: sumar 1');
    expect(screen.getByRole('dialog', { name: 'Juego para Ana' })).toBeInTheDocument();
  });
});

describe('libreta', () => {
  it('se escribe con su teclado, de uno en uno, y la ronda va de una vez', async () => {
    const { sheet } = open(game('Chinchón', 'ROUND_POINTS', { target: 100 }));
    tap('2');
    tap('5');
    tap('Siguiente');
    tap('Cierra con -10');
    tap('Apuntar ronda');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([25, -10]);
  });

  it('con una ronda de camino no se apunta otra', () => {
    open(game('Chinchón', 'ROUND_POINTS', { target: 100 }), actions({ adding: 1 }));
    tap('2');
    expect(screen.getByRole('button', { name: 'Apuntar ronda' })).toBeDisabled();
  });
});

it('acabada la partida, se termina desde la mesa y se olvida lo suyo', () => {
  const shown = magic();
  const { sheet, show } = open(shown);
  tap('Bea: quitar 1');
  show({ ...shown, state: { ...shown.state, finished: true, leaderSideIds: [701] } });
  tap('Terminar partida');
  expect(sheet.finish).toHaveBeenCalled();
});
